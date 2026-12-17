import { activityStart, memberActivity, reached, workedDays, type MemberActivity } from '@legarec/contracts';
import { Controller, Get, Inject, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Staff } from '../../platform/access/access';
import { Database } from '../../platform/database/database';
import { forbidden, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import type { StaffActor } from '../account/account.service';
import { SettingValues } from '../settings/values';

interface Read {
  role: string | null;
  /** Null when the person has no activity to follow: unknown, or neither an officer nor a manager. */
  subject: string | null;
  days: MemberActivity['days'];
  calls: number;
  due: number;
  kept: number;
  cashed: number;
}
const amount = (text: string) => Number(text.replace(/\s/gu, '').replace(',', '.')) || 0;

/**
 * The activity of a collaborator (11/12/2026): one's own in « Mon compte », that of an officer or of the manager on their
 * sheet, for the Director and the manager. Counted on the cases PostgreSQL lets the reader see, hence never by the
 * Developer, who sees none.
 */
@ApiTags('members')
@Controller('staff')
export class ActivityController {
  constructor(@Inject(Database) private readonly database: Database) {}

  @Get('account/activity')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @ApiOkResponse({ standardSchema: memberActivity })
  async own(): Promise<MemberActivity> {
    const read = await this.read((currentActor() as StaffActor).userId);
    if (!read.role || read.role === 'DEVELOPER') throw forbidden();
    return this.answer(read);
  }

  @Get('members/:id/activity')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @ApiOkResponse({ standardSchema: memberActivity })
  async member(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string): Promise<MemberActivity> {
    const read = await this.read(id);
    // The role as PostgreSQL knows it: individual figures are for the Director and the manager alone.
    if (read.role !== 'DIRECTOR' && read.role !== 'COLLECTION_MANAGER') throw forbidden();
    if (!read.subject) throw notFound();
    return this.answer(read);
  }

  private async read(userId: string): Promise<Read> {
    const today = dayOf(new Date());
    const from = activityStart(today);
    const month = `${today.slice(0, 7)}-01`;
    const due = new Date(Date.parse(`${today}T12:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);
    const [{ data }] = (await this.database.tx.$queryRaw<{ data: Read }[]>`
      WITH acts AS (
        SELECT (qualified_at AT TIME ZONE 'Europe/Paris')::date AS day, 'calls' AS kind FROM calls WHERE taken_by = ${userId}::uuid
        UNION ALL
        SELECT (coalesce(sent_at, created_at) AT TIME ZONE 'Europe/Paris')::date, 'reminders' FROM sendings
          WHERE created_by = ${userId}::uuid AND status = 'SENT' AND template <> 'IMPORTED'
        UNION ALL
        SELECT (occurred_at AT TIME ZONE 'Europe/Paris')::date, 'messages' FROM exchanges
          WHERE author_id = ${userId}::uuid AND direction = 'OUT' AND state = 'SENT'
        UNION ALL
        SELECT (created_at AT TIME ZONE 'Europe/Paris')::date, 'payments' FROM payments WHERE recorded_by = ${userId}::uuid
      ), days AS (
        SELECT day, count(*) FILTER (WHERE kind = 'calls') AS calls, count(*) FILTER (WHERE kind = 'reminders') AS reminders,
          count(*) FILTER (WHERE kind = 'messages') AS messages, count(*) FILTER (WHERE kind = 'payments') AS payments
        FROM acts WHERE day BETWEEN ${from}::date AND ${today}::date GROUP BY day
      ), promises AS (
        -- The promises as « Équipe » counts them (question 204): kept, what was promised came between the call and the day.
        SELECT l.promise_on AS due_on,
          (SELECT coalesce(sum(p.amount_cents), 0) FROM payments p WHERE p.case_id = l.case_id AND p.status <> 'BOUNCED'
            AND p.received_on >= (l.qualified_at AT TIME ZONE 'Europe/Paris')::date AND p.received_on <= l.promise_on) >= l.promise_cents AS kept
        FROM calls l WHERE l.taken_by = ${userId}::uuid AND l.outcome = 'PROMISE_TO_PAY' AND l.promise_cents IS NOT NULL AND l.promise_on IS NOT NULL
        UNION ALL
        SELECT pp.first_due_on, CASE WHEN pp.status IN ('ACTIVE', 'DONE') THEN true WHEN pp.status = 'DEFAULT' THEN false END
        FROM payment_plans pp WHERE pp.requested_by = ${userId}::uuid AND pp.status NOT IN ('REFUSED', 'CANCELLED', 'EXPIRED')
      ), met AS (SELECT kept FROM promises WHERE kept IS NOT NULL AND due_on >= ${due}::date AND due_on < ${today}::date)
      SELECT jsonb_build_object(
        'role', app.staff_role(),
        'subject', (SELECT u.id FROM users u WHERE u.id = ${userId}::uuid AND u.role IN ('CLAIMS_OFFICER', 'COLLECTION_MANAGER') AND u.status <> 'INVITED'),
        'days', (SELECT coalesce(jsonb_agg(to_jsonb(days) ORDER BY day), '[]') FROM days),
        'calls', (SELECT coalesce(sum(calls), 0) FROM days WHERE day >= ${month}::date),
        'due', (SELECT count(*) FROM met),
        'kept', (SELECT count(*) FROM met WHERE kept),
        'cashed', (SELECT coalesce(sum(p.amount_cents), 0) FROM payments p JOIN cases c ON c.id = p.case_id
          WHERE c.officer_id = ${userId}::uuid AND p.status <> 'BOUNCED' AND p.received_on BETWEEN ${month}::date AND ${today}::date)
      ) AS data`) as [{ data: Read }];
    return data;
  }

  private async answer(read: Read): Promise<MemberActivity> {
    const today = dayOf(new Date());
    const settings = await SettingValues.read(this.database.tx);
    return {
      from: activityStart(today),
      to: today,
      days: read.days,
      goals: [
        ...reached('calls', read.calls, Math.floor(amount(settings.text('firm', 'regles', 'call-goal'))) * workedDays(today)),
        ...reached('promises', read.kept, read.due),
        ...reached('cashed', read.cashed, Math.round(amount(settings.text('firm', 'regles', 'monthly-goal')) * 100)),
      ],
    };
  }
}
