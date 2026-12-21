import { personName, type callCampaigns, type CallCampaign, type newCallCampaign } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Audit } from '../../platform/audit/audit';
import { Clock } from '../../platform/clock';
import { Database } from '../../platform/database/database';
import { conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** A campaign brings this many cases at most into the queue, the latest first. */
export const CAMPAIGN_SHOWN = 100;
const frenchDay = (date: Date) => {
  const day = dayOf(date);
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
};

export interface Campaign {
  id: string;
  name: string;
  minDaysLate: number;
  minAmountCents: bigint | null;
  creditorId: string | null;
}

/**
 * The campaigns of calls (question 242): a name and who it gathers, offered on the page Appels by « Changer de campagne ».
 * Nothing leaves from here: a campaign only adds cases to the queue, where 3CX calls them by the `tel:` link of the screen.
 */
@Injectable()
export class CallCampaigns {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  /** The campaigns offered (not archived), by name; the creditors to limit a new one to, for those who create them. */
  async list(): Promise<z.infer<typeof callCampaigns>> {
    const { tx } = this.database;
    const canManage = await this.calls();
    const rows = await tx.callCampaign.findMany({ where: { archivedAt: null }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 200 });
    const ids = [...new Set(rows.flatMap((row) => [row.creditorId, row.createdById, row.onBehalfOfId]).filter((id): id is string => id !== null))];
    const [creditors, authors] = await Promise.all([
      tx.creditor.findMany({
        where: canManage ? {} : { id: { in: ids } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 1000,
        select: { id: true, name: true },
      }),
      tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } }),
    ]);
    const creditorName = new Map(creditors.map((row) => [row.id, row.name]));
    const authorName = new Map(authors.map((row) => [row.id, personName(row.firstName, row.lastName)]));
    // The delegated Developer created it for the Director (question 410): both names, as the history of a case says them.
    const authorOf = (row: (typeof rows)[number]) => {
      const author = authorName.get(row.createdById) ?? '—';
      const director = row.onBehalfOfId ? authorName.get(row.onBehalfOfId) : undefined;
      return director ? `${author} pour le compte de ${director}` : author;
    };
    return {
      canManage,
      campaigns: rows.map((row): CallCampaign => ({
        id: row.id,
        name: row.name,
        minDaysLate: row.minDaysLate,
        minAmount: row.minAmountCents === null ? null : Number(row.minAmountCents),
        creditorId: row.creditorId,
        creditor: row.creditorId ? (creditorName.get(row.creditorId) ?? null) : null,
        author: authorOf(row),
        created: frenchDay(row.createdAt),
      })),
      creditors: canManage ? creditors : [],
    };
  }

  /**
   * A new campaign, by any collaborator who calls (question 427), the delegated Developer for the Director (question 410); two
   * campaigns offered never share a name.
   */
  async add(body: z.infer<typeof newCallCampaign>): Promise<{ id: string }> {
    const { tx } = this.database;
    if (!(await this.calls())) throw forbidden();
    if (body.creditorId !== null && (!UUID.test(body.creditorId) || !(await tx.creditor.findUnique({ where: { id: body.creditorId }, select: { id: true } }))))
      throw invalid({ field: 'creditorId' });
    await this.free(body.name);
    const made = await tx.callCampaign.create({
      data: {
        name: body.name,
        minDaysLate: body.minDaysLate,
        minAmountCents: body.minAmount === null ? null : BigInt(body.minAmount),
        creditorId: body.creditorId,
      },
      select: { id: true },
    });
    await this.audit.log({ action: 'CALL_CAMPAIGN_ADDED', entity: { type: 'call_campaign', id: made.id } });
    return made;
  }

  /** Archived (no longer offered), or taken back by the « Annuler » of its toast. */
  async archive(id: string, archived: boolean): Promise<void> {
    const { tx } = this.database;
    if (!(await this.calls())) throw forbidden();
    if (!UUID.test(id)) throw notFound();
    const found = await tx.callCampaign.findUnique({ where: { id }, select: { name: true, archivedAt: true } });
    if (!found) throw notFound();
    if ((found.archivedAt !== null) === archived) return;
    if (!archived) await this.free(found.name);
    await tx.callCampaign.update({ where: { id }, data: { archivedAt: archived ? this.clock.now() : null }, select: { id: true } });
    await this.audit.log({ action: archived ? 'CALL_CAMPAIGN_ARCHIVED' : 'CALL_CAMPAIGN_RESTORED', entity: { type: 'call_campaign', id } });
  }

  /** The campaign chosen on the page, while it is offered; none otherwise (the calls of the day). */
  async chosen(id: string | undefined): Promise<Campaign | null> {
    if (!id) return null;
    return this.database.tx.callCampaign.findFirst({
      where: { id, archivedAt: null },
      select: { id: true, name: true, minDaysLate: true, minAmountCents: true, creditorId: true },
    });
  }

  /**
   * The cases of a campaign: open, the first letter sent (no call before it), neither in dispute, nor in litigation, nor
   * under a plan that runs, nor under a promise of payment whose day has not passed; their oldest invoice unpaid late by
   * the days of the campaign at least, of its creditor, for its amount at least; on the cases one acts on (the Director:
   * their own). The latest first, then the largest amounts. The caps of contact and the collective procedures are read
   * with the rest of the queue.
   */
  cases(campaign: Campaign, today: string, director: string | null) {
    return this.database.tx.$queryRaw<{ caseId: string; late: number }[]>`
      SELECT c.id AS "caseId", (${today}::date - min(i.due_on))::int AS late
      FROM cases c
      JOIN case_invoices i ON i.case_id = c.id AND i.principal_paid_cents < i.principal_cents AND i.state <> 'DISPUTED'
      WHERE c.closed_on IS NULL AND c.anonymized_at IS NULL AND c.first_letter_on IS NOT NULL
        AND c.status NOT IN ('DISPUTE', 'ON_HOLD', 'LITIGATION', 'SETTLED', 'LOST')
        AND (${campaign.creditorId}::uuid IS NULL OR c.creditor_id = ${campaign.creditorId}::uuid)
        AND (${director}::uuid IS NULL OR c.officer_id = ${director}::uuid)
        AND app.can_act_on_case(c.officer_id)
        AND NOT EXISTS (SELECT 1 FROM payment_plans pp WHERE pp.case_id = c.id AND pp.status = 'ACTIVE')
        AND NOT EXISTS (
          SELECT 1 FROM (
            SELECT k.promise_on FROM calls k WHERE k.case_id = c.id AND k.outcome = 'PROMISE_TO_PAY' AND k.promise_on IS NOT NULL
            ORDER BY k.qualified_at DESC LIMIT 1
          ) p WHERE p.promise_on >= ${today}::date
        )
      GROUP BY c.id
      HAVING ${today}::date - min(i.due_on) >= ${campaign.minDaysLate}::int
        AND (${campaign.minAmountCents}::bigint IS NULL OR sum(i.principal_cents - i.principal_paid_cents) >= ${campaign.minAmountCents}::bigint)
      ORDER BY late DESC, sum(i.principal_cents - i.principal_paid_cents) DESC, c.id
      LIMIT ${CAMPAIGN_SHOWN}::int`;
  }

  private async free(name: string) {
    const taken = await this.database.tx.callCampaign.findFirst({
      where: { archivedAt: null, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (taken) throw conflict('NAME_TAKEN');
  }

  /**
   * Creates and archives the campaigns, as PostgreSQL knows them (policies of `call_campaigns`): whoever calls, and the
   * Developer acting for the Director with the administrative delegation (question 410).
   */
  private async calls(): Promise<boolean> {
    const [row] = await this.database.tx.$queryRaw<{ calls: boolean }[]>`
      SELECT coalesce(app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR app.reads_as_delegate(NULL), false) AS calls`;
    return row?.calls === true;
  }
}
