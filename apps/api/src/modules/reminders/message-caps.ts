import { Inject, Injectable } from '@nestjs/common';
import { Audit } from '../../platform/audit/audit';
import { Clock } from '../../platform/clock';
import { currentActor } from '../../platform/http/context';
import { Database } from '../../platform/database/database';
import { databaseCode } from '../../platform/database/codes';
import { conflict, forbidden } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { SettingValues } from '../settings/values';
import { capOf, capPeriod } from './contact-rules';

/** Who may go beyond the cap of contacts (question 214); PostgreSQL asks it again (`app.check_message_cap`). */
const OVERRIDERS: ReadonlySet<string> = new Set(['COLLECTION_MANAGER', 'DIRECTOR', 'DEVELOPER']);

/**
 * The cap of contacts on an SMS or an e-mail a colleague writes to a debtor (question 241): checked once the message is
 * queued, in the same transaction: a refusal is raised by PostgreSQL, and takes it back with the rest of the request. An answer to a message
 * received less than 7 days before goes, and does not count.
 */
@Injectable()
export class MessageCaps {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  /** Before anything is written: a reason from someone who may not give one is refused at once. */
  mayOverride(reason: string | undefined): void {
    const actor = currentActor();
    if (reason !== undefined && !(actor.kind === 'staff' && OVERRIDERS.has(actor.role))) throw forbidden();
  }

  /** 409 `CONTACT_CAP` when the cap is reached without a reason; the reason is kept on the message otherwise. */
  async check(exchangeId: string, channel: 'EMAIL' | 'SMS', reason: string | undefined): Promise<void> {
    const { tx } = this.database;
    const settings = await SettingValues.read(tx);
    const { cap } = capOf(channel, (field) => settings.text('firm', 'relances', field));
    const [from, to] = capPeriod(channel, dayOf(this.clock.now()));
    let row: { outcome: string | null } | undefined;
    try {
      [row] = await tx.$queryRaw<{ outcome: string | null }[]>`
        SELECT app.check_message_cap(${exchangeId}::uuid, ${cap}::int, ${from}::date, ${to}::date, ${reason ?? null}) AS outcome`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      // Refused by PostgreSQL: the transaction is lost, and the message queued with it.
      if (code === 'LGCAP') throw conflict('CONTACT_CAP');
      throw error;
    }
    if (row?.outcome !== 'OVERRIDDEN') return;
    // Who, when and which message: never the reason, which stays on the message.
    await this.audit.log({ action: 'CONTACT_CAP_OVERRIDDEN', entity: { type: 'exchange', id: exchangeId } });
    const [found] = await tx.$queryRaw<{ case_id: string }[]>`SELECT case_id FROM exchanges WHERE id = ${exchangeId}::uuid`;
    if (found)
      await tx.$executeRaw`SELECT app.add_case_event(${found.case_id}::uuid, 'CAP_OVERRIDDEN', 'Dérogation au plafond de contacts', ${channel === 'SMS' ? 'SMS' : 'E-mail'}, 'warning'::event_tone, false)`;
  }
}
