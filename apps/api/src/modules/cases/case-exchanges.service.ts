import {
  caseExchangesBlocks,
  deliveryMatches,
  deliveryStatus,
  type Block,
  type CaseExchangeItem,
  type CaseExchangeList,
  type caseExchangesQuery,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { containing, nothing, sql } from '../../platform/database/sql';
import { dayOf } from '../../platform/format';
import { conversationExchanges } from './conversation-exchanges';
import { importedEmailExchanges, letterExchanges, reminderExchanges, shownExchange, type ExchangeLine } from './deliveries';

type Query = z.infer<typeof caseExchangesQuery>;
type Filters = Omit<Query, 'page' | 'size'> & Partial<Pick<Query, 'page' | 'size'>>;

/** Lines read from each source at most: beyond, a shorter period or a filter shows the others. */
export const EXCHANGES_READ = 2_000;
const DAY_MS = 86_400_000;

interface CaseRow {
  id: string;
  reference: string;
  siret: string | null;
  creditor: string;
  name: string;
  kind: 'COMPANY' | 'SOLE_TRADER' | 'INDIVIDUAL';
  found: boolean;
}

/** `05/12/2026`, in Paris. */
const dayText = (at: Date) => {
  const day = dayOf(at);
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
};
const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/gu, '').toLowerCase();

/**
 * « Échanges » of Débiteurs (10/12/2026): the letters, simple or registered, the e-mail reminders, the e-mails and the SMS
 * of all the cases the account reads, read as the page of each case reads them (`letterExchanges`, `reminderExchanges`,
 * `conversationExchanges`). PostgreSQL decides which cases: nothing here filters by role, and the Developer reads none.
 * Nothing is asked of MySendingBox nor La Poste here: their webhooks and the clock (`letters-tracking`) keep it current.
 */
@Injectable()
export class CaseExchangesService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  async list(query: string, filters: Query): Promise<CaseExchangeList> {
    const { items, total, limited, counts } = await this.read(query, filters);
    const start = (filters.page - 1) * filters.size;
    return { items: items.slice(start, start + filters.size), total, limited, counts };
  }

  /** The whole list as the screen filters it: the blocks of the file, written in the audit log. */
  async export(query: string, filters: Filters): Promise<Block[]> {
    const { items } = await this.read(query, filters);
    await this.audit.log({
      action: 'CASE_EXCHANGES_EXPORTED',
      params: { count: items.length },
      ...(filters.creditor === 'all' ? {} : { entity: { type: 'creditor', id: filters.creditor } }),
    });
    return caseExchangesBlocks(items);
  }

  private async read(
    query: string,
    { creditor, channel, direction, state, period }: Filters,
  ): Promise<{ items: CaseExchangeItem[]; total: number; limited: boolean; counts: CaseExchangeList['counts'] }> {
    const { tx } = this.database;
    const text = query.trim();
    // The cases the policies show, and those the search names by their debtor, reference or postal address.
    const cases = await tx.$queryRaw<CaseRow[]>`
      SELECT c.id, c.reference, c.debtor_siret AS siret, k.name AS creditor, d.name, d.kind,
        ${
          text
            ? sql`(unaccent(d.name) ILIKE ${containing(text)} OR c.reference ILIKE ${containing(text)} OR c.debtor_siret LIKE ${containing(text.replace(/\s/gu, ''))} OR unaccent(c.external_reference) ILIKE ${containing(text)}
          OR unaccent(concat_ws(' ', c.debtor_address, c.debtor_postal_code, c.debtor_city)) ILIKE ${containing(text)})`
            : sql`true`
        } AS found
      FROM cases c JOIN creditors k ON k.id = c.creditor_id JOIN debtors d ON d.id = c.debtor_id
      WHERE true ${creditor === 'all' ? nothing : sql`AND c.creditor_id = ${creditor}::uuid`}`;
    // Each state counted, whatever the filter « Statut »: the key figures of « Suivi des courriers » (13/12/2026).
    const counts = Object.fromEntries(deliveryStatus.options.map((state) => [state, 0])) as CaseExchangeList['counts'];
    if (cases.length === 0) return { items: [], total: 0, limited: false, counts };
    const byId = new Map(cases.map((row) => [row.id, row]));
    const scope = { caseId: { in: cases.map((row) => row.id) }, ...(period === 'all' ? {} : { since: new Date(Date.now() - Number(period) * DAY_MS) }) };
    const letters =
      channel === 'LETTER' || channel === 'REGISTERED_LETTER'
        ? [channel]
        : channel === 'all' || channel === 'POSTAL'
          ? (['LETTER', 'REGISTERED_LETTER'] as const)
          : [];
    const conversations = channel === 'EMAIL' || channel === 'SMS' ? [channel] : channel === 'all' ? (['EMAIL', 'SMS'] as const) : [];
    // A letter or a reminder is always sent.
    const sent = direction !== 'IN';
    // One after the other: a single transaction.
    const sources: ExchangeLine[][] = [
      sent && letters.length ? await letterExchanges(tx, scope, EXCHANGES_READ, [...letters]) : [],
      sent && (channel === 'all' || channel === 'EMAIL') ? await reminderExchanges(tx, scope, EXCHANGES_READ) : [],
      sent && (channel === 'all' || channel === 'EMAIL') ? await importedEmailExchanges(tx, scope, EXCHANGES_READ) : [],
      conversations.length
        ? await conversationExchanges(tx, scope, EXCHANGES_READ, { channels: [...conversations], ...(direction === 'all' ? {} : { direction }) })
        : [],
    ];
    const limited = sources.some((lines) => lines.length >= EXCHANGES_READ);
    const sought = folded(text);
    const found = sources.flat().filter((line) => !sought || byId.get(line.caseId)?.found || line.sought.some((value) => folded(value).includes(sought)));
    for (const line of found) if (line.delivery) counts[line.delivery] += 1;
    const lines = found.filter((line) => deliveryMatches(state, line.delivery)).toSorted((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id));
    // Who asked for a letter or a reminder; nobody for the clock of the scenarios.
    const asked = [...new Set(lines.flatMap((line) => (line.author === undefined && line.authorId ? [line.authorId] : [])))];
    const names = new Map(
      asked.length
        ? (await tx.user.findMany({ where: { id: { in: asked } }, select: { id: true, firstName: true, lastName: true } })).map((user) => [
            user.id,
            `${user.firstName} ${user.lastName}`,
          ])
        : [],
    );
    const items = lines.map((line): CaseExchangeItem => {
      const found = byId.get(line.caseId)!;
      return {
        ...shownExchange(line),
        author: line.author === undefined ? (line.authorId ? (names.get(line.authorId) ?? 'automatique') : 'automatique') : line.author,
        thread: line.thread ?? null,
        caseId: line.caseId,
        reference: found.reference,
        siret: found.siret,
        debtor: found.name,
        isIndividual: found.kind === 'INDIVIDUAL',
        creditor: found.creditor,
        date: dayText(line.at),
        tracking: line.tracking,
      };
    });
    return { items, total: items.length, limited, counts };
  }
}
