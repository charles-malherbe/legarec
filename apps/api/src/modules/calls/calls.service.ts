import {
  CALL_OUTCOMES,
  callDisputeRequest,
  DAY_CALLS,
  callRecapTexts,
  contactHours,
  RECAP_OUTCOMES,
  formatCents,
  formatPhone,
  TCX_CODES,
  type CallQualification,
  type CallTarget,
  type callsData,
  type Coordinate,
  type incomingCall,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { aiSettings } from '../../ai/ai.jobs';
import { CALL_SUMMARY_SETTING } from '../../ai/call.jobs';
import { callProposal } from '../../ai/prompts/call-summary';
import { Audit } from '../../platform/audit/audit';
import { Clock } from '../../platform/clock';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database, type Transaction } from '../../platform/database/database';
import { conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { dayOf, startOfDay, timeOf } from '../../platform/format';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { ArchiveError, Recordings } from '../../platform/storage/recordings';
import type { StaffActor } from '../account/account.service';
import { normalized } from '../cases/cases.service';
import { askCreditor, creditorAccountsOf } from '../cases/creditor-requests';
import { PaymentLinks } from '../cases/payment-links';
import { lateDays } from '../creditors/late';
import { insolventCases } from '../insolvency/insolvency';
import { capOf, capPeriod } from '../reminders/contact-rules';
import { checkCondemnation, condemnation, condemnationNote, lastFact, type Fact } from '../reminders/delivery-facts';
import { readAiSetup, readServices } from '../settings/services';
import { SettingValues } from '../settings/values';
import { Vault } from '../vault/vault';
import { CallCampaigns } from './campaigns';
import { recordingBinding } from './recordings';
import { transcriptBinding } from '../../ai/call.jobs';

const DAY_MS = 86_400_000;
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const short = (date: Date) => `${dayOf(date).slice(8, 10)}/${dayOf(date).slice(5, 7)}`;
/** « 1 000 € », « 1 250.50 € »: written as every amount (decimal point since 13/12/2026). */
const euros = (cents: number) => formatCents(cents);
const LABELS = Object.fromEntries(CALL_OUTCOMES.map((item) => [item.code, item.label])) as Record<CallQualification['outcome'], string>;
/** What a sheet answers when nobody was reached. */
const UNREACHED: ReadonlySet<string> = new Set(['ABSENT', 'NO_ANSWER', 'WRONG_NUMBER']);
/** A call missed is offered back for a week: calling back answers it, it never counts in the caps. */
const MISSED_DAYS = 7;
/** The calls of a sheet: those of the last twelve hours, on the same case. */
const SHEET_MS = 12 * 3_600_000;
/** The window of an incoming call. */
const RINGING_MS = 2 * 60_000;
/** The queue shows at most this many cases. */
const SHOWN = 200;
/** A promise of payment not kept is offered for a month after its day, then left to the agenda. */
const PROMISE_DAYS = 30;
/** What was done to a coordinate, after its kind (« Téléphone vérifié »). */
const DONE: Record<string, string> = {
  ADDED: 'ajouté',
  REPLACED: 'remplacé',
  VERIFIED: 'vérifié',
  INVALIDATED: 'marqué invalide',
  MADE_PRIMARY: 'devenu principal',
  CHANGED: 'modifié',
  RESTORED: 'rétabli',
};
/** The sheet is taken back while its toast lasts, and a little more. */
const UNDO_MS = 10 * 60_000;
/**
 * The summary of a call is awaited this long after « Résumer » (a few seconds to a minute in practice, decision of
 * 26/11/2026): past it, the screen says it could not be prepared.
 */
const SUMMARY_WAIT_MS = 5 * 60_000;
/** What the assistant asks of a colleague: thirty summaries an hour at most (question 367). */
const SUMMARY_LIMIT = { name: 'ai-call-summary', max: 30, seconds: 3600 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** Who speaks in the lines quoted: never a name, the transcription does not know who is who (question 365). */
const SPEAKERS = { COLLABORATEUR: 'Vous', INTERLOCUTEUR: 'Interlocuteur' } as const;

type Data = z.infer<typeof callsData>;
type Incoming = z.infer<typeof incomingCall>;
/** What the window of a call shows of its case. */
const CALLER = {
  reference: true,
  debtorSiret: true,
  contactName: true,
  depositedName: true,
  debtor: { select: { name: true } },
  creditor: { select: { name: true } },
} as const;
interface ShownCase {
  reference: string;
  debtorSiret: string | null;
  contactName: string | null;
  depositedName: string | null;
  debtor: { name: string };
  creditor: { name: string };
}
interface Entry {
  caseId: string;
  kind: CallTarget['kind'];
  reason: string;
  slot: string;
  priority: CallTarget['priority'];
  exempt: boolean;
}

/**
 * The calls of the team. 3CX places them (`tel:` link of the screens) and receives them; the API keeps what was said and
 * offers whom to call. PostgreSQL decides which cases each one reads and acts on: nothing here filters by role but the
 * Director, who calls only on their own cases.
 */
@Injectable()
export class CallsService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(PaymentLinks) private readonly links: PaymentLinks,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(Recordings) private readonly recordings: Recordings,
    @Inject(Vault) private readonly vault: Vault,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(CallCampaigns) private readonly campaigns: CallCampaigns,
  ) {}

  /**
   * The queue of the day and the session of the caller: the calls planned in the agenda up to today, the calls missed
   * this week not called back, the promises of payment not kept (`brokenPromises`), and the cases called today. A debtor
   * whose cap of calls is reached this week is left out, whatever the creditor; calling back a missed call answers it,
   * and is exempt. A debtor in a collective procedure not lifted for the case is left out too (watch of the BODACC).
   * With a campaign chosen (question 242), its cases follow what the day asks, under the same rules; without one, or once
   * it is archived, the calls of the day alone.
   */
  async queue(actor: StaffActor, campaignId?: string): Promise<Data> {
    const { tx } = this.database;
    const now = this.clock.now();
    const today = dayOf(now);
    const settings = await SettingValues.read(tx);
    const campaign = await this.campaigns.chosen(campaignId);
    const { kept, today_ } = await this.entries(actor, now, settings, campaign);
    const me = await tx.user.findUnique({ where: { id: actor.userId }, select: { extension: true } });
    const tcx = await this.reachable();
    // The licence of 4 extensions (19/12/2026): no recording is fetched, so nothing is summarized after the call.
    const api = await this.withApi();
    const aiAfterCall = tcx === 'CONNECTED' && api && (await this.summaries(settings));
    const targets = await this.targets(kept, today, actor, aiAfterCall);
    const done = (caseId: string) => today_.filter((row) => row.caseId === caseId).findLast((row) => row.outcome !== null)?.outcome ?? null;
    const lastOpen = today_.findLast((row) => row.endedAt === null);
    const qualified = today_.filter((row) => row.outcome !== null);
    const reached = qualified.filter((row) => !UNREACHED.has(row.outcome!));
    const promises = qualified.filter((row) => row.outcome === 'PROMISE_TO_PAY');
    const promised = promises.reduce((sum, row) => sum + Number(row.promiseCents ?? 0), 0);
    const durations = today_.filter((row) => row.endedAt).map((row) => row.endedAt!.getTime() - row.startedAt.getTime());
    const average = durations.length ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length / 1000) : 0;
    const corrected = await tx.caseContact.count({ where: { createdBy: actor.userId, source: 'CALL', createdAt: { gte: startOfDay(today) } } });
    const instance = settings.text('technical', 'secrets', 'instance');
    const demo = await this.examples();
    return {
      // The campaign chosen, or the queue of the day without one (question 242).
      campaign: campaign?.name ?? DAY_CALLS,
      campaignId: campaign?.id ?? null,
      line: settings.text('firm', 'cabinet', 'phone'),
      extension: me?.extension ?? null,
      pbxUrl: /^https:\/\/[^/?#\s]+$/u.test(instance) ? instance : null,
      tcx,
      licence: api ? 'WITH_API' : 'WITHOUT_API',
      aiAfterCall,
      targets: demo ? [] : targets.map((target) => ({ ...target, doneOutcome: done(target.caseId) })),
      active:
        !demo && lastOpen && targets.some((target) => target.caseId === lastOpen.caseId)
          ? { caseId: lastOpen.caseId, seconds: Math.max(0, Math.round((now.getTime() - lastOpen.startedAt.getTime()) / 1000)), announced: false, phone: '' }
          : null,
      colleagues: await colleaguesOf(tx, actor.userId),
      stats: {
        calls: today_.length,
        // Paramètres › Règles et validations › Objectifs; empty: no ratio is shown (question 97).
        target: Number.parseInt(settings.text('firm', 'regles', 'call-goal'), 10) || 0,
        reached: reached.length,
        promises: promises.length ? `${promises.length} · ${euros(promised)}` : '0',
        duration: average ? `${Math.floor(average / 60)} min ${String(average % 60).padStart(2, '0')}` : '—',
        corrected,
      },
      demo,
    };
  }

  /** The cases of the day still to call, for the menu: those of the queue without a campaign that no call of today qualified. */
  async waiting(actor: StaffActor): Promise<number> {
    // The page shows its examples: they are nobody to call.
    if (await this.examples()) return 0;
    const { kept, today_ } = await this.entries(actor, this.clock.now(), await SettingValues.read(this.database.tx), null);
    const done = new Set(today_.filter((row) => row.outcome !== null).map((row) => row.caseId));
    return kept.filter((entry) => !done.has(entry.caseId)).length;
  }

  /** In production while the telephony is « Simulé » (11/12/2026): the page shows its examples, the queue is not sent. */
  private async examples(): Promise<boolean> {
    return this.config.NODE_ENV === 'production' && !(await readServices(this.database.tx, this.config.NODE_ENV)).telephony;
  }

  /** The entries of the queue, one per case, and the calls this person placed today. */
  private async entries(actor: StaffActor, now: Date, settings: SettingValues, campaign: Awaited<ReturnType<CallCampaigns['chosen']>>) {
    const { tx } = this.database;
    const today = dayOf(now);
    const relances = (field: string) => settings.text('firm', 'relances', field);
    const mine = actor.role === 'DIRECTOR' ? { officerId: actor.userId } : {};
    const open = { closedOn: null, anonymizedAt: null, ...mine };
    const [planned, missed, today_, broken, gathered] = await Promise.all([
      tx.plannedReminder.findMany({
        where: { kind: 'CALL', doneAt: null, dueOn: { lte: asDate(today) }, case: open },
        orderBy: [{ dueOn: 'asc' }, { dueTime: 'asc' }],
        take: SHOWN,
        select: { id: true, caseId: true, dueOn: true, dueTime: true, title: true },
      }),
      tx.call.findMany({
        where: { direction: 'INBOUND', answeredAt: null, startedAt: { gte: new Date(now.getTime() - MISSED_DAYS * DAY_MS) }, case: open },
        orderBy: { startedAt: 'asc' },
        take: SHOWN,
        select: { caseId: true, startedAt: true },
      }),
      tx.call.findMany({
        where: { direction: 'OUTBOUND', takenBy: actor.userId, startedAt: { gte: startOfDay(today) } },
        orderBy: { startedAt: 'asc' },
        select: { caseId: true, startedAt: true, outcome: true, endedAt: true, promiseCents: true },
      }),
      this.brokenPromises(today, actor.role === 'DIRECTOR' ? actor.userId : null),
      campaign ? this.campaigns.cases(campaign, today, actor.role === 'DIRECTOR' ? actor.userId : null) : Promise.resolve([]),
    ]);
    const callbacks = new Set(
      (
        await tx.call.findMany({
          where: { recallReminderId: { in: planned.map((row) => row.id) } },
          select: { recallReminderId: true },
        })
      ).map((row) => row.recallReminderId),
    );
    // A missed call is answered by a call to the case placed after it.
    const placed = await tx.call.findMany({
      where: { direction: 'OUTBOUND', caseId: { in: missed.map((row) => row.caseId) } },
      select: { caseId: true, startedAt: true },
    });
    // Nobody is offered to call a debtor in a collective procedure (watch of the BODACC), neither as planned, nor to call
    // back, nor for a promise not kept; the calls of the day stay in the session.
    const insolvent = await insolventCases(
      tx,
      [...missed, ...planned, ...broken, ...gathered].map((row) => row.caseId),
    );
    const entries: Entry[] = [
      ...missed
        .filter((row) => !insolvent.has(row.caseId) && !placed.some((call) => call.caseId === row.caseId && call.startedAt > row.startedAt))
        .map((row) => ({
          caseId: row.caseId,
          kind: 'MISSED' as const,
          reason: `Appel manqué le ${short(row.startedAt)} à ${timeOf(row.startedAt)} · rappeler`,
          slot: 'Maintenant',
          priority: 'HIGH' as const,
          exempt: true,
        })),
      ...planned
        .filter((row) => !insolvent.has(row.caseId))
        .map((row) => {
          const late = dayOf(row.dueOn) < today;
          return {
            caseId: row.caseId,
            kind: callbacks.has(row.id) ? ('CALLBACK' as const) : ('CALL' as const),
            reason: row.title,
            slot: late || !row.dueTime || row.dueTime <= timeOf(now) ? 'Maintenant' : row.dueTime,
            priority: late ? ('HIGH' as const) : row.dueTime && row.dueTime > timeOf(now) ? ('NORMAL' as const) : ('MEDIUM' as const),
            exempt: false,
          };
        }),
      ...broken
        .filter((row) => !insolvent.has(row.caseId))
        .map((row) => ({
          caseId: row.caseId,
          kind: 'PROMISE' as const,
          reason: `Promesse non tenue : ${euros(Number(row.promised))} pour le ${row.promiseOn.slice(8, 10)}/${row.promiseOn.slice(5, 7)}${
            Number(row.received) > 0 ? `, ${euros(Number(row.received))} reçus` : ''
          } · rappeler`,
          slot: 'Maintenant',
          priority: 'HIGH' as const,
          exempt: false,
        })),
      ...gathered
        .filter((row) => !insolvent.has(row.caseId))
        .map((row) => ({
          caseId: row.caseId,
          kind: 'CAMPAIGN' as const,
          reason: `Campagne « ${campaign!.name} » · ${row.late} jours de retard`,
          slot: 'Aujourd’hui',
          priority: 'NORMAL' as const,
          exempt: false,
        })),
      ...today_.map((row) => ({
        caseId: row.caseId,
        kind: 'CALL' as const,
        reason: 'Appelé aujourd’hui',
        slot: timeOf(row.startedAt),
        priority: 'NORMAL' as const,
        exempt: true,
      })),
    ];
    // One entry per case, the first one; only the cases one acts on.
    const seen = new Set<string>();
    const unique = entries.filter((entry) => !seen.has(entry.caseId) && seen.add(entry.caseId));
    const ids = unique.map((entry) => entry.caseId);
    const acting = new Set(
      ids.length === 0
        ? []
        : (await tx.$queryRaw<{ id: string }[]>`SELECT id FROM cases WHERE id = ANY (${ids}::uuid[]) AND app.can_act_on_case(officer_id)`).map((row) => row.id),
    );
    const [from, to] = capPeriod('CALL', today);
    const { cap } = capOf('CALL', relances);
    const capped = new Set(
      ids.length === 0
        ? []
        : (await tx.$queryRaw<{ id: string }[]>`SELECT app.calls_over_cap(${ids}::uuid[], ${from}::date, ${to}::date, ${cap}::int) AS id`).map((row) => row.id),
    );
    const kept = unique.filter((entry) => acting.has(entry.caseId) && (entry.exempt || !capped.has(entry.caseId)));
    return { kept, today_ };
  }

  /**
   * The promises of payment not kept (07/12/2026), on the open cases one reads. Only the last promise of a case counts
   * (`LAST_PROMISE`): its day has passed in Paris, less than `PROMISE_DAYS` ago, and the case has received less than
   * the promised amount since the call, cheques returned unpaid apart. A payment after the day takes the case out: there
   * is nothing left to ask. So does a call qualified after the day, a dispute or a litigation, or a plan that runs. No
   * table, no task: the entry is read with the queue, and counts in the cap of calls.
   */
  private brokenPromises(today: string, director: string | null) {
    return this.database.tx.$queryRaw<{ caseId: string; promiseOn: string; promised: bigint; received: bigint }[]>`
      SELECT b.case_id AS "caseId", b.promise_on::text AS "promiseOn", b.promise_cents AS promised, b.received
      FROM (
        SELECT l.case_id, l.promise_on, l.promise_cents,
          (SELECT coalesce(sum(p.amount_cents), 0)::bigint FROM payments p WHERE p.case_id = l.case_id AND p.status <> 'BOUNCED'
            AND p.received_on >= (l.qualified_at AT TIME ZONE 'Europe/Paris')::date) AS received
        FROM cases c
        CROSS JOIN LATERAL (
          SELECT k.case_id, k.promise_on, k.promise_cents, k.qualified_at FROM calls k
          WHERE k.case_id = c.id AND k.outcome = 'PROMISE_TO_PAY' AND k.promise_on IS NOT NULL
          ORDER BY k.qualified_at DESC LIMIT 1
        ) l
        WHERE c.closed_on IS NULL AND c.anonymized_at IS NULL AND c.status NOT IN ('DISPUTE', 'ON_HOLD', 'LITIGATION')
          AND (${director}::uuid IS NULL OR c.officer_id = ${director}::uuid)
          AND l.promise_cents IS NOT NULL
          AND l.promise_on < ${today}::date AND l.promise_on >= ${today}::date - ${PROMISE_DAYS}::int
          AND NOT EXISTS (SELECT 1 FROM payment_plans pp WHERE pp.case_id = c.id AND pp.status = 'ACTIVE')
          AND NOT EXISTS (
            SELECT 1 FROM calls q WHERE q.case_id = c.id AND q.qualified_at IS NOT NULL AND (q.qualified_at AT TIME ZONE 'Europe/Paris')::date > l.promise_on
          )
      ) b
      WHERE b.received < b.promise_cents
      ORDER BY b.promise_on ASC
      LIMIT ${SHOWN}::int`;
  }

  /** The assistant summarizes the calls: the AI and its transcription configured on the server, and on in Paramètres › Assistant IA. */
  private async summaries(settings: SettingValues): Promise<boolean> {
    return (await readAiSetup(this.database.tx, this.config.NODE_ENV))?.transcription != null && aiSettings(settings, CALL_SUMMARY_SETTING).on;
  }

  /**
   * Simulated (outside production, or « Simulé » in Paramètres techniques › Téléphonie), everything answers. In
   * « Production », without its two keys, 3CX cannot be reached and the screen says so.
   */
  private async reachable(): Promise<Data['tcx']> {
    const services = await readServices(this.database.tx, this.config.NODE_ENV);
    // Without the API (licence of 4 extensions, 19/12/2026), nothing is asked of 3CX: neither keys nor address are needed.
    if (!services.telephony || !services.telephonyApi) return 'CONNECTED';
    const [row] = await this.database.tx.$queryRaw<{ ready: boolean }[]>`SELECT app.telephony_ready() AS ready`;
    return row?.ready === true ? 'CONNECTED' : 'DOWN';
  }

  /** « Licence 3CX » of Paramètres techniques › Téléphonie (19/12/2026): with 8 extensions, the Call Control API. */
  private async withApi(): Promise<boolean> {
    return (await readServices(this.database.tx, this.config.NODE_ENV)).telephonyApi;
  }

  private async targets(entries: readonly Entry[], today: string, actor: StaffActor, aiAfterCall: boolean): Promise<CallTarget[]> {
    if (entries.length === 0) return [];
    const { tx } = this.database;
    const cases = await tx.case.findMany({
      where: { id: { in: entries.map((entry) => entry.caseId) } },
      select: {
        id: true,
        reference: true,
        creditorId: true,
        debtorSiret: true,
        contactName: true,
        contactTitle: true,
        depositedName: true,
        debtor: { select: { name: true, siren: true } },
        creditor: { select: { name: true } },
        invoices: { orderBy: [{ dueOn: 'asc' }, { number: 'asc' }], select: { number: true, dueOn: true, principalCents: true, principalPaidCents: true } },
        contacts: { orderBy: [{ kind: 'desc' }, { isPrimary: 'desc' }, { createdAt: 'asc' }], take: 50 },
        events: { orderBy: { occurredAt: 'desc' }, take: 4, select: { title: true, detail: true, occurredAt: true } },
      },
    });
    const history = await tx.caseContactEvent.findMany({
      where: { caseId: { in: cases.map((row) => row.id) } },
      orderBy: { occurredAt: 'desc' },
      take: 500,
      select: { caseId: true, contactId: true, actorId: true, actorLabel: true, what: true, occurredAt: true },
    });
    // What Resend said of the reminders sent to these addresses (lot Q): a simulated sending never hears from it.
    const facts: Fact[] = await tx.sending.findMany({
      where: {
        caseId: { in: cases.map((row) => row.id) },
        channel: 'EMAIL',
        simulated: false,
        contactId: { not: null },
        OR: [{ deliveredAt: { not: null } }, { undeliveredAt: { not: null } }, { complainedAt: { not: null } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: { contactId: true, deliveredAt: true, undeliveredAt: true, undeliveredReason: true, complainedAt: true },
    });
    // « Demander l'avis du créancier » (07/12/2026): the accounts of each creditor's space, as app.ask_creditor counts them.
    const creditorIds = [...new Set(cases.map((row) => row.creditorId))];
    const accounts = new Map(await Promise.all(creditorIds.map(async (id) => [id, await creditorAccountsOf(tx, id)] as const)));
    // The months of a plan without consent, as app.ask_plan reads them (17/12/2026).
    const thresholds = new Map(
      cases.length
        ? (
            await tx.$queryRaw<
              { id: string; months: number | null }[]
            >`SELECT id::text, app.plan_threshold(id) AS months FROM unnest(${cases.map((row) => row.id)}::uuid[]) id`
          ).map((row) => [row.id, row.months ?? 6] as const)
        : [],
    );
    const byId = new Map(cases.map((row) => [row.id, row]));
    const proposals = await this.proposals(
      cases.map((row) => row.id),
      actor,
      aiAfterCall,
    );
    return entries.flatMap((entry) => {
      const found = byId.get(entry.caseId);
      if (!found) return [];
      const open = found.invoices.filter((invoice) => invoice.principalPaidCents < invoice.principalCents);
      const oldest = open[0]?.dueOn ?? null;
      const contactsById = new Map(found.contacts.map((contact) => [contact.id, contact]));
      const events = history.filter((row) => row.caseId === found.id);
      const factsOf = (contactId: string) => facts.filter((fact) => fact.contactId === contactId);
      /** Marked as wrong by the application, after Resend (question 224) or Hunter.io (13/12/2026), and not touched since. */
      const condemned = (contactId: string) => {
        const contact = contactsById.get(contactId);
        const last = events.find((row) => row.contactId === contactId);
        if (!contact || contact.status !== 'INVALID' || last?.what !== 'INVALIDATED' || last.actorId !== null) return null;
        return condemnation(factsOf(contactId), contact.invalidatedAt) ?? checkCondemnation(contact);
      };
      const coordinates: Coordinate[] = found.contacts.map((contact) => {
        const marked = contact.kind === 'EMAIL' ? condemned(contact.id) : null;
        const heard = contact.kind === 'EMAIL' && contact.status !== 'INVALID' ? lastFact(factsOf(contact.id)) : null;
        return {
          id: contact.id,
          kind: contact.kind,
          label: contact.label,
          value: contact.kind === 'PHONE' ? formatPhone(contact.value) : contact.value,
          status: contact.status,
          primary: contact.isPrimary,
          // « rebond Resend le 12/11 » of the mockup; neither the address nor the message.
          note: marked ? condemnationNote(marked) : (heard ?? `ajouté le ${short(contact.createdAt)}`),
        };
      });
      /** One line of the history of the coordinates, in words: neither the number nor the address. */
      const said = (row: (typeof events)[number]) => {
        const kind = contactsById.get(row.contactId)?.kind;
        const marked = row.what === 'INVALIDATED' && row.actorId === null && kind === 'EMAIL' ? condemned(row.contactId) : null;
        if (marked) return `Adresse e-mail marquée invalide (${marked.reason})`;
        return `${kind === 'PHONE' ? 'Téléphone' : kind === 'EMAIL' ? 'E-mail' : 'Coordonnée'} ${DONE[row.what] ?? 'modifié'}`;
      };
      return [
        {
          caseId: found.id,
          kind: entry.kind,
          debtor: found.depositedName ?? found.debtor.name,
          siret: found.debtorSiret ?? found.debtor.siren ?? '',
          creditor: found.creditor.name,
          creditorId: found.creditorId,
          creditorAccounts: accounts.get(found.creditorId) ?? 0,
          planMonths: thresholds.get(found.id) ?? 6,
          contact: found.contactName ?? 'Aucun interlocuteur',
          role: found.contactTitle ?? '',
          amount: open.reduce((sum, invoice) => sum + invoice.principalCents - invoice.principalPaidCents, 0),
          daysLate: lateDays(oldest, today) ?? 0,
          reference: found.reference,
          reason: entry.reason,
          slot: entry.slot,
          priority: entry.priority,
          coordinates,
          coordinateHistory: events
            .slice(0, 10)
            .map((row) => ({ when: `${short(row.occurredAt)} ${timeOf(row.occurredAt)}`, text: `${row.actorLabel} · ${said(row)}` })),
          invoices: open.map((invoice) => ({ number: invoice.number, due: dayOf(invoice.dueOn), amount: invoice.principalCents - invoice.principalPaidCents })),
          note: '',
          doneOutcome: null,
          history: found.events.map((event) => ({
            channel: 'Dossier',
            text: event.detail ? `${event.title} : ${event.detail}` : event.title,
            when: short(event.occurredAt),
          })),
          aiPending: proposals.get(found.id)?.pending ?? false,
          aiAsked: proposals.get(found.id)?.asked ?? false,
          ai: proposals.get(found.id)?.ai ?? null,
        },
      ];
    });
  }

  /**
   * The sheet proposed by the assistant after the last call of the caller on each case, while that call is not qualified,
   * whatever was decided on it (the screen keeps what was applied or ignored); whether « Résumer » was pressed for it
   * (question 362), and whether its summary is still awaited: asked a few minutes ago, nothing in the journal for it yet.
   */
  private async proposals(caseIds: readonly string[], actor: StaffActor, aiAfterCall: boolean) {
    const { tx } = this.database;
    const now = this.clock.now();
    const calls = await tx.call.findMany({
      where: { caseId: { in: [...caseIds] }, takenBy: actor.userId, startedAt: { gte: new Date(now.getTime() - SHEET_MS) }, qualifiedAt: null },
      orderBy: { startedAt: 'desc' },
      select: { id: true, caseId: true, summaryAskedAt: true },
    });
    const last = new Map<string, (typeof calls)[number]>();
    for (const call of calls) if (!last.has(call.caseId)) last.set(call.caseId, call);
    const journal =
      last.size === 0
        ? []
        : await tx.aiSuggestion.findMany({
            where: { feature: 'CALL_SUMMARY', callId: { in: [...last.values()].map((call) => call.id) } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { callId: true, outcome: true, output: true },
          });
    const shown = new Map<string, { pending: boolean; asked: boolean; ai: CallTarget['ai'] }>();
    for (const [caseId, call] of last) {
      const rows = journal.filter((row) => row.callId === call.id);
      const proposed = rows.find((row) => row.outcome === 'SUGGESTED');
      const parsed = proposed ? callProposal.safeParse(proposed.output) : null;
      shown.set(caseId, {
        pending: aiAfterCall && call.summaryAskedAt !== null && now.getTime() - call.summaryAskedAt.getTime() < SUMMARY_WAIT_MS && rows.length === 0,
        asked: call.summaryAskedAt !== null,
        ai: parsed?.success ? { ...parsed.data, lines: parsed.data.lines.map((line) => ({ who: SPEAKERS[line.who], text: line.text })) } : null,
      });
    }
    return shown;
  }

  /** The last call of the caller on the case, of the twelve hours before, not qualified yet. */
  private lastCall(caseId: string, actor: StaffActor) {
    return this.database.tx.call.findFirst({
      where: { caseId, takenBy: actor.userId, startedAt: { gte: new Date(this.clock.now().getTime() - SHEET_MS) }, qualifiedAt: null },
      orderBy: { startedAt: 'desc' },
      select: { id: true, endedAt: true, recordingAnnounced: true, summaryAskedAt: true },
    });
  }

  /** The case of a call, read (404) and acted on (403) by the caller, still open (409). */
  private async acting(actor: StaffActor, caseId: string) {
    const { tx } = this.database;
    const found = await tx.case.findFirst({
      where: { id: caseId },
      select: { id: true, creditorId: true, officerId: true, closedOn: true, anonymizedAt: true },
    });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    if (row?.may !== true) throw forbidden();
    if (found.closedOn || found.anonymizedAt) throw conflict('CASE_CLOSED');
    return found;
  }

  /** The last call of the caller on the case, of the twelve hours before; a new one when there is none. */
  private async current(caseId: string, creditorId: string, actor: StaffActor, unqualified: boolean) {
    const { tx } = this.database;
    const since = new Date(this.clock.now().getTime() - SHEET_MS);
    const found = await tx.call.findFirst({
      where: { caseId, takenBy: actor.userId, startedAt: { gte: since }, ...(unqualified ? { qualifiedAt: null } : {}) },
      orderBy: { startedAt: 'desc' },
      select: { id: true, endedAt: true },
    });
    if (found) return { ...found, made: false };
    const made = await tx.call.create({ data: { caseId, creditorId, direction: 'OUTBOUND' }, select: { id: true, endedAt: true } });
    return { ...made, made: true };
  }

  /**
   * The call on the case ends: noted on the line, and 3CX is asked to drop what is under way on the extension of the
   * caller. A call placed by the `tel:` link of the screen is known from here.
   */
  async hangup(actor: StaffActor, caseId: string): Promise<void> {
    const found = await this.acting(actor, caseId);
    const call = await this.current(found.id, found.creditorId, actor, true);
    if (call.endedAt) return;
    await this.database.tx.call.update({ where: { id: call.id }, data: { endedAt: this.clock.now() }, select: { id: true } });
    // Without the API (licence of 4 extensions, 19/12/2026), the call is ended in the 3CX app: nothing is asked of 3CX.
    if (!(await this.withApi())) return;
    await this.outbox.add({ queue: 'maintenance', name: 'tcx-drop', payload: { call: call.id, case: found.id }, dedupeKey: `tcx-drop:${call.id}` });
  }

  /**
   * The sheet of the call (8 qualifications, the code of TCX_CODES), on the last call of the caller on the case, or on a
   * call noted now. A callback plans a call in the agenda; the calls planned up to today on the case are done. The recap
   * by e-mail (07/12/2026) leaves last, from the colleague's mailbox, by the rules of a payment link. The SMS with the payment link leaves, by the
   * rules of a payment link. A dispute with the reminders suspended puts the case in dispute, with its reason in the
   * history (app.dispute_by_call); otherwise only the call is noted. « Demander l'avis du créancier » of a dispute asks the
   * creditor in « Demandes » of its space, as from the case (07/12/2026); refused, the whole sheet is.
   */
  async qualify(actor: StaffActor, caseId: string, sheet: CallQualification): Promise<void> {
    if (sheet.tcxCode !== TCX_CODES[sheet.outcome]) throw invalid({ fields: ['tcxCode'] });
    const matches =
      (sheet.outcome === 'PROMISE_TO_PAY') === (sheet.promise !== null) &&
      (sheet.outcome === 'PAYMENT_PLAN') === (sheet.months !== null) &&
      (sheet.outcome === 'CALLBACK') === (sheet.recall !== null) &&
      (sheet.outcome === 'ALREADY_PAID' || sheet.alreadyPaid === null) &&
      (sheet.outcome === 'DISPUTE' || sheet.dispute === null) &&
      (sheet.outcome === 'ABSENT' || sheet.absent === null);
    if (!matches) throw invalid({ fields: ['outcome'] });
    // The recap tells what was said: only after a call where somebody answered, to the address the confirmation showed.
    if (sheet.sendRecap && !RECAP_OUTCOMES.includes(sheet.outcome)) throw invalid({ fields: ['sendRecap'] });
    if (sheet.sendRecap && !sheet.recapRecipient) throw invalid({ fields: ['recapRecipient'] });
    const found = await this.acting(actor, caseId);
    // The SMS with the link to the payment portal (lot T): its rules hold, and refuse the sheet with it.
    if (sheet.absent?.smsLink) await this.links.toMobile(found.id);
    const { tx } = this.database;
    const now = this.clock.now();
    const call = await this.current(found.id, found.creditorId, actor, true);
    const recall = sheet.recall ? await this.planCallback(found.id, found.creditorId, sheet.recall, now) : null;
    // Free texts stay on the line, never in the history: the sheet is read from the call.
    const notes =
      sheet.outcome === 'ALREADY_PAID' && sheet.alreadyPaid
        ? `${sheet.notes}${sheet.notes ? '\n' : ''}Référence du paiement : ${sheet.alreadyPaid.reference}`
        : sheet.notes;
    await tx.call.update({
      where: { id: call.id },
      data: {
        endedAt: call.endedAt ?? now,
        recordingAnnounced: sheet.announced,
        outcome: sheet.outcome,
        tcxCode: sheet.tcxCode,
        interlocutor: sheet.interlocutor,
        notes: notes.slice(0, 5000),
        promiseCents: sheet.promise ? BigInt(sheet.promise.amount) : null,
        promiseOn: sheet.promise ? asDate(sheet.promise.date) : null,
        promiseMethod: sheet.promise?.method ?? null,
        planMonths: sheet.months,
        recall: sheet.recall,
        recallReminderId: recall,
        qualifiedAt: now,
      },
      select: { id: true },
    });
    await tx.plannedReminder.updateMany({
      where: { caseId: found.id, kind: 'CALL', doneAt: null, dueOn: { lte: asDate(dayOf(now)) }, ...(recall ? { id: { not: recall } } : {}) },
      data: { doneAt: now },
    });
    // A sheet proposed by the assistant and not decided on is ignored: the sheet saved is the colleague's (question 369).
    await tx.aiSuggestion.updateMany({
      where: { callId: call.id, feature: 'CALL_SUMMARY', outcome: 'SUGGESTED', decision: 'PENDING' },
      data: { decision: 'IGNORED' },
    });
    // The recording announced is copied from 3CX into the bucket of the recordings, once per call (question 245), as long
    // as that bucket is there (question 383): the task says so.
    // Never with the licence of 4 extensions (19/12/2026): no recording is looked for from Legarec.
    if (sheet.announced && (await this.withApi()))
      await this.outbox.add({ queue: 'maintenance', name: 'call-recording', payload: { call: call.id }, dedupeKey: `call-recording:${call.id}` });
    const detail = sheet.promise ? `${LABELS[sheet.outcome]} · ${euros(sheet.promise.amount)} le ${short(asDate(sheet.promise.date))}` : LABELS[sheet.outcome];
    await tx.$executeRaw`SELECT app.add_case_event(${found.id}::uuid, 'CALL_QUALIFIED', 'Appel', ${detail}, 'neutral'::event_tone, false)`;
    if (sheet.dispute?.suspendReminders) await tx.$executeRaw`SELECT app.dispute_by_call(${call.id}::uuid, ${sheet.dispute.reason})`;
    // After the dispute in the history: a case closed, a space nobody reads or another number of accounts refuses it all.
    // The schema of the sheet asks for `accounts` with `askCreditor`.
    if (sheet.dispute?.askCreditor && sheet.dispute.accounts !== undefined) {
      const { reason, accounts } = sheet.dispute;
      await askCreditor(tx, this.outbox, { caseId: found.id, topic: 'OTHER', text: callDisputeRequest(reason), accounts, detail: 'Avis sur la contestation' });
    }
    // Last, as the case now stands: a dispute that suspends the reminders refuses it, and the whole sheet with it.
    if (sheet.sendRecap && sheet.recapRecipient) {
      const facts = await tx.case.findUniqueOrThrow({
        where: { id: found.id },
        select: { reference: true, creditor: { select: { name: true } }, debtor: { select: { kind: true } } },
      });
      const texts = callRecapTexts({
        reference: facts.reference,
        creditor: facts.creditor.name,
        day: dayOf(now),
        portalUrl: this.config.DEBTOR_PORTAL_URL,
        individual: facts.debtor.kind === 'INDIVIDUAL',
        sheet,
      });
      await this.links.recap(found.id, sheet.recapRecipient, texts);
    }
  }

  /** The callback asked: in an hour, tomorrow at 10:00, next Friday at 9:00, on a day of the firm; « Autre date » is chosen in the agenda. */
  private async planCallback(caseId: string, creditorId: string, recall: NonNullable<CallQualification['recall']>, now: Date): Promise<string | null> {
    if (recall === 'custom') return null;
    const { tx } = this.database;
    const today = dayOf(now);
    let day: string;
    let time: string;
    if (recall === '1h') {
      const later = new Date(now.getTime() + 3_600_000);
      day = dayOf(later);
      time = timeOf(later);
    } else {
      time = recall === 'tomorrow' ? '10:00' : '09:00';
      day = shift(today, 1);
      if (recall === 'friday') while (new Date(`${day}T12:00:00Z`).getUTCDay() !== 5) day = shift(day, 1);
    }
    const settings = await SettingValues.read(tx);
    const hours = contactHours((field) => settings.text('firm', 'relances', field));
    // Two weeks never go without a day the firm calls on: the loop ends whatever the settings say.
    for (let tries = 0; tries < 14 && recall !== '1h' && hours.outsideHours('CALL', day, time); tries += 1) day = shift(day, 1);
    const warning = hours.outsideHours('CALL', day, time);
    const { id } = await tx.plannedReminder.create({
      data: { caseId, creditorId, kind: 'CALL', dueOn: asDate(day), dueTime: time, title: 'Rappel demandé', warning: warning?.slice(0, 200) ?? null },
      select: { id: true },
    });
    return id;
  }

  /**
   * « Annuler » of the toast: the last sheet of the caller on the case is taken back, with the callback it planned and the
   * dispute it started (app.undo_call_dispute), a few minutes after at most. The history says so; the calls planned and
   * done stay done. What left stays: the SMS, the request to the creditor (« Annuler la demande » on the case); the screen
   * offers no « Annuler » after either.
   */
  async unqualify(actor: StaffActor, caseId: string): Promise<void> {
    const found = await this.acting(actor, caseId);
    const { tx } = this.database;
    const now = this.clock.now();
    const call = await tx.call.findFirst({
      where: { caseId: found.id, takenBy: actor.userId, qualifiedAt: { gte: new Date(now.getTime() - UNDO_MS) } },
      orderBy: { qualifiedAt: 'desc' },
      select: { id: true, recallReminderId: true },
    });
    if (!call) return;
    // Before the sheet is emptied: the status the case had is kept on a sheet « Litige » until then.
    await tx.$executeRaw`SELECT app.undo_call_dispute(${call.id}::uuid)`;
    await tx.call.update({
      where: { id: call.id },
      data: {
        outcome: null,
        tcxCode: null,
        interlocutor: null,
        notes: null,
        promiseCents: null,
        promiseOn: null,
        promiseMethod: null,
        planMonths: null,
        recall: null,
        recallReminderId: null,
        qualifiedAt: null,
      },
      select: { id: true },
    });
    if (call.recallReminderId) await tx.plannedReminder.deleteMany({ where: { id: call.recallReminderId, doneAt: null } });
    await tx.$executeRaw`SELECT app.add_case_event(${found.id}::uuid, 'CALL_UNQUALIFIED', 'Fiche d’appel annulée', NULL, 'neutral'::event_tone, false)`;
  }

  /**
   * After a call whose recording was announced (docs/ia.md, « Appels »): the worker reads the recording at 3CX, has it
   * transcribed and asks the assistant for the sheet of the call, shown on the screen to be applied or ignored. Asked by
   * « Résumer » once the call has ended and its recording was announced, never at the hang-up (question 362); once per
   * call. Off on
   * the server, in Paramètres › Assistant IA, without 3CX or with its licence of 4 extensions: 409 AI_OFF. No call of the caller ended on the case in the
   * last twelve hours, or its sheet saved: 409 NO_CALL.
   */
  async aiSummary(actor: StaffActor, caseId: string): Promise<void> {
    const found = await this.acting(actor, caseId);
    const { tx } = this.database;
    if (!(await this.withApi()) || !(await this.summaries(await SettingValues.read(tx))) || (await this.reachable()) !== 'CONNECTED') throw conflict('AI_OFF');
    const call = await this.lastCall(found.id, actor);
    if (!call?.endedAt) throw conflict('NO_CALL');
    await this.limits.take(SUMMARY_LIMIT, actor.userId);
    // « Résumer » is offered once the announcement is confirmed: it says so for the call, and when it was asked.
    if (call.summaryAskedAt === null || !call.recordingAnnounced)
      await tx.call.update({
        where: { id: call.id },
        data: { recordingAnnounced: true, summaryAskedAt: call.summaryAskedAt ?? this.clock.now() },
        select: { id: true },
      });
    await this.outbox.add({ queue: 'ai', name: 'call-summary', payload: { call: call.id, by: actor.userId }, dedupeKey: `call-summary:${call.id}` });
  }

  /**
   * « Appliquer à la fiche » or « Ignorer » on the sheet proposed after the last call of the caller on the case: said in
   * the journal of the assistant, once (the first decision stays). Nothing proposed: 404.
   */
  async aiDecision(actor: StaffActor, caseId: string, decision: 'ACCEPTED' | 'IGNORED'): Promise<void> {
    const found = await this.acting(actor, caseId);
    const { tx } = this.database;
    const call = await this.lastCall(found.id, actor);
    const proposed =
      call &&
      (await tx.aiSuggestion.findFirst({
        where: { callId: call.id, caseId: found.id, feature: 'CALL_SUMMARY', outcome: 'SUGGESTED' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, decision: true },
      }));
    if (!proposed) throw notFound();
    if (proposed.decision !== 'PENDING') return;
    await tx.aiSuggestion.updateMany({ where: { id: proposed.id, decision: 'PENDING' }, data: { decision } });
  }

  /**
   * The recording of a call (Équipe › Appels passés, « Écouter »), decrypted for whoever reads its case: the Director and the
   * manager, and the delegated Developer for the Director (question 410; the route says who). Each listening goes in the
   * audit (decision of 25/11/2026, question 117). None, or a case one does not read: 404. Since 12/12/2026 it is read on
   * the SFTP server of the firm, where 3CX archives it: not set, or the file no longer there, 404; the server does not
   * answer, 409 `ARCHIVE_UNREACHABLE`. One copied before comes encrypted from the storage of the files.
   */
  async recording(callId: string): Promise<Buffer> {
    if (!UUID.test(callId)) throw notFound();
    const row = await this.database.tx.callRecording.findFirst({ where: { callId }, select: { id: true, storageKey: true, archivePath: true } });
    if (!row) throw notFound();
    let sound: Buffer;
    if (row.archivePath) {
      let found: Buffer | null;
      try {
        found = await this.recordings.archived(row.archivePath);
      } catch (error) {
        if (!(error instanceof ArchiveError)) throw error;
        if (error.code === 'UNREACHABLE') throw conflict('ARCHIVE_UNREACHABLE');
        throw notFound();
      }
      if (!found) throw notFound();
      sound = found;
    } else if (row.storageKey) {
      sound = this.vault.openBytesFor(recordingBinding(row.id), await this.recordings.read(row.storageKey));
    } else throw notFound();
    await this.audit.log({ action: 'CALL_RECORDING_PLAYED', entity: { type: 'call', id: callId } });
    return sound;
  }

  /**
   * The transcription of a call (question 396, answer of 11/12/2026), decrypted for the Director and the manager, and the
   * delegated Developer for the Director (question 410; the route and PostgreSQL say who) on a case they read; each reading
   * goes in the audit. None, or out of reach: 404.
   */
  async transcript(callId: string): Promise<{ text: string }> {
    if (!UUID.test(callId)) throw notFound();
    const [row] = await this.database.tx.$queryRaw<{ id: string; text_cipher: Uint8Array }[]>`SELECT * FROM app.call_transcript(${callId}::uuid)`;
    if (!row) throw notFound();
    const text = this.vault.openFor(transcriptBinding(row.id), row.text_cipher);
    await this.audit.log({ action: 'CALL_TRANSCRIPT_READ', entity: { type: 'call', id: callId } });
    return { text };
  }

  /**
   * A call ringing on the extension of the caller, from a number of a case they read: the window opens on it. The delegated
   * Developer reads only the cases he handles for the Director (question 410), never one of a Director.
   */
  async incoming(actor: StaffActor): Promise<Incoming> {
    const { tx } = this.database;
    const me = await tx.user.findUnique({ where: { id: actor.userId }, select: { extension: true } });
    if (!me?.extension) return { call: null };
    const now = this.clock.now();
    const call = await tx.call.findFirst({
      where: {
        direction: 'INBOUND',
        extension: me.extension,
        seenAt: null,
        startedAt: { gte: new Date(now.getTime() - RINGING_MS) },
      },
      orderBy: { startedAt: 'desc' },
      select: {
        caseId: true,
        phone: true,
        case: { select: CALLER },
      },
    });
    if (!call) return { call: null };
    return { call: await this.shown(call.caseId, call.phone ?? '', call.case) };
  }

  /**
   * The case of a number that rings, told by the extension itself (26/12/2026): the licence of 4 extensions gives no API, but
   * the application of 3CX starts Legarec with the number. By the rule of `app.record_incoming_call`: a case still open, one's
   * own first, then the last one the number was added to. PostgreSQL gives only the cases the caller reads.
   */
  async told(actor: StaffActor, phone: string): Promise<Incoming> {
    const caller = normalized('PHONE', phone);
    const { tx } = this.database;
    const contacts = await tx.caseContact.findMany({
      where: { kind: 'PHONE', status: { not: 'INVALID' }, valueNormalized: caller, case: { closedOn: null, anonymizedAt: null } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { caseId: true, case: { select: { ...CALLER, officerId: true } } },
    });
    const found = contacts.find((item) => item.case.officerId === actor.userId) ?? contacts[0];
    return { call: found ? await this.shown(found.caseId, caller, found.case) : null };
  }

  private async shown(caseId: string, phone: string, found: ShownCase): Promise<NonNullable<Incoming['call']>> {
    const last = await this.database.tx.caseEvent.findFirst({ where: { caseId }, orderBy: { occurredAt: 'desc' }, select: { title: true, occurredAt: true } });
    const company = found.depositedName ?? found.debtor.name;
    return {
      caseId,
      name: found.contactName ?? company,
      company,
      phone: formatPhone(phone),
      reference: found.reference,
      siret: found.debtorSiret,
      creditor: found.creditor.name,
      last: last ? `Dernier échange : ${last.title.toLowerCase()} le ${short(last.occurredAt)}, ${timeOf(last.occurredAt)}` : 'Aucun échange',
    };
  }

  /**
   * The window was answered or declined: it does not open again. Answered, the call is the caller's; the delegated Developer's
   * is taken for the Director (question 410).
   */
  async takeIncoming(actor: StaffActor, answered: boolean, caseId?: string): Promise<void> {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<{ taken: boolean }[]>`SELECT app.take_incoming_call(${answered}) AS taken`;
    if (!answered || !caseId || row?.taken) return;
    // Told by the extension (`told`): noted as received, so that it does not count in the caps of the calls placed.
    const found = await this.acting(actor, caseId);
    await tx.$queryRaw`SELECT app.note_incoming_call(${found.id}::uuid) AS noted`;
  }
}

/** How the page Appels names the state of an extension read at 3CX (question 243), and whether a transfer may go to it. */
const PRESENCE: Record<string, { state: string; available: boolean }> = {
  AVAILABLE: { state: 'Disponible', available: true },
  ON_CALL: { state: 'En appel', available: false },
  PAUSE: { state: 'En pause', available: true },
  ABSENT: { state: 'Absent', available: false },
};
/**
 * The colleagues one may transfer a call to: the team with an extension, with the state of their extension as the worker
 * last read it at 3CX. Unread for a minute (3CX not connected, or not answering), « Statut inconnu », and a transfer stays
 * possible: 3CX itself says when nobody answers.
 */
async function colleaguesOf(tx: Transaction, me: string) {
  const people = await tx.user.findMany({
    where: { status: 'ACTIVE', extension: { not: null }, id: { not: me }, role: { not: 'CREDITOR' } },
    orderBy: { extension: 'asc' },
    take: 50,
    select: { extension: true, firstName: true, lastName: true },
  });
  const read = await tx.$queryRaw<{ extension: string; state: string }[]>`SELECT * FROM app.colleague_presence()`;
  const states = new Map(read.map((row) => [row.extension, row.state]));
  return people.map((person) => ({
    extension: person.extension!,
    name: `${person.firstName} ${person.lastName}`,
    ...(PRESENCE[states.get(person.extension!) ?? ''] ?? { state: 'Statut inconnu', available: true }),
  }));
}
