import {
  planMethod,
  dayPlus,
  formatCents,
  pastTolerance,
  planDates,
  planDaysOf,
  splitPlan,
  type PaymentPlan,
  type PlanState,
  type planRequest,
  type PlanSimulation,
  type plansData,
  DISCARDABLE_PLAN_STATES,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Audit } from '../../platform/audit/audit';
import { Database, type Transaction } from '../../platform/database/database';
import { takenIndex } from '../../platform/database/codes';
import { conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import type { StaffActor } from '../cases/cases.service';
import { dayText } from '../creditors/mandates';
import { SettingValues } from '../settings/values';
import { balanceOf, Ledgers } from './ledger';
import type { Day } from './money';

type Installment = PaymentPlan['installments'][number];
const RUNNING = ['ACTIVE', 'DEFAULT'] as const;
const OPEN = ['PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', ...RUNNING] as const;
const ENDED = ['DONE', 'CANCELLED', 'EXPIRED'] as const;
/** Ended plans stay in the list a year (tab « Clos »). */
const ENDED_SHOWN_DAYS = 365;
const short = (day: Day) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const spaced = (siren: string) => siren.replace(/(\d{3})(\d{3})(\d{3})/u, '$1 $2 $3');
/** The days of the plans in Paramètres › Règles et validations (17/12/2026). */
export const planDaysFrom = (values: SettingValues) => planDaysOf((field) => values.text('firm', 'regles', field));

/**
 * Where each installment stands, from the payments of the case since the plan was asked: what was paid fills the
 * installments in order. A bounced cheque counts for nothing. One installment missed: the plan is in default (question 145,
 * instead of « 2 impayés ou plus » of the mockup; there is no « late » plan any more).
 */
export function installmentStates(
  rows: { number: number; dueOn: Day; amount: number }[],
  paidSince: number,
  today: Day,
): { installments: Installment[]; missed: number; left: number } {
  let pot = paidSince;
  const installments = rows.map((row) => {
    const covered = Math.min(pot, row.amount);
    pot -= covered;
    const state: Installment['state'] = covered === row.amount ? 'PAID' : row.dueOn < today ? 'MISSED' : 'UPCOMING';
    return { number: row.number, date: row.dueOn, amount: row.amount, state, left: row.amount - covered };
  });
  return {
    installments: installments.map(({ left: _left, ...rest }) => rest),
    missed: installments.filter((row) => row.state === 'MISSED').length,
    left: installments.reduce((sum, row) => sum + row.left, 0),
  };
}

/** What a plan holds to find its next installment: read with the rights of whoever asks. */
export const PLAN_INSTALLMENTS = {
  status: true,
  caseId: true,
  createdAt: true,
  installments: { orderBy: { number: 'asc' as const }, select: { number: true, dueOn: true, amountCents: true } },
};

/**
 * How many plans of a case suspend its reminders (question 303, 07/12/2026): accepted by the debtor and running, with no
 * installment unpaid beyond the tolerance after the payments received since the plan was made, cheques returned unpaid
 * apart (as Échéanciers says « En défaut »). A plan in default suspends nothing: the reminders resume, as the mockup says (« tant
 * que le plan est respecté »). Read with the rights of whoever asks.
 */
export async function respectedPlans(tx: Transaction, caseId: string, today: Day): Promise<number> {
  const [plans, payments, values] = await Promise.all([
    tx.paymentPlan.findMany({ where: { caseId, status: { in: [...RUNNING] } }, select: PLAN_INSTALLMENTS }),
    tx.payment.findMany({ where: { caseId, status: { not: 'BOUNCED' } }, select: { receivedOn: true, amountCents: true } }),
    SettingValues.read(tx),
  ]);
  const { tolerance } = planDaysFrom(values);
  return plans.filter((plan) => {
    const since = dayText(plan.createdAt);
    const paid = payments.filter((payment) => dayText(payment.receivedOn) >= since).reduce((sum, payment) => sum + payment.amountCents, 0);
    const rows = plan.installments.map((row) => ({ number: row.number, dueOn: dayText(row.dueOn), amount: row.amountCents }));
    // In default only past the tolerance (17/12/2026): until then, the plan still holds the reminders.
    return !pastTolerance(installmentStates(rows, paid, today).installments, today, tolerance);
  }).length;
}

/**
 * `respectedPlans`, read only when the case has a plan that runs (`running`, its count of `ACTIVE` or `DEFAULT` plans): most cases have
 * none.
 */
export const respectedOf = async (tx: Transaction, caseId: string, running: number, today: Day): Promise<number> =>
  running > 0 ? respectedPlans(tx, caseId, today) : 0;

/**
 * The next installment of a plan that runs (question 221): the first one not paid yet that is still to come, with the number
 * of installments of the plan. Null when the plan does not run, or when nothing is left to come.
 */
export async function nextInstallment(
  ledgers: Ledgers,
  plan: { status: string; caseId: string; createdAt: Date; installments: { number: number; dueOn: Date; amountCents: number }[] },
  today: Day,
): Promise<{ number: number; dueOn: Day; amount: number; count: number } | null> {
  if (plan.status !== 'ACTIVE' && plan.status !== 'DEFAULT') return null;
  const ledger = await ledgers.read(plan.caseId, today);
  const since = dayText(plan.createdAt);
  const paid = (ledger?.counted ?? []).filter((entry) => entry.on >= since).reduce((sum, entry) => sum + entry.amount, 0);
  const { installments } = installmentStates(
    plan.installments.map((row) => ({ number: row.number, dueOn: dayText(row.dueOn), amount: row.amountCents })),
    paid,
    today,
  );
  const next = installments.find((row) => row.state === 'UPCOMING');
  return next ? { number: next.number, dueOn: next.date, amount: next.amount, count: installments.length } : null;
}

/** « Durée maximale sans validation » of Paramètres: what a case without a mandate takes (app.plan_threshold). */
const firmThresholdOf = (values: SettingValues) => Number.parseInt(values.text('firm', 'regles', 'duration'), 10) || 6;
const name = (person: { firstName: string; lastName: string } | null) => (person ? `${person.firstName} ${person.lastName}` : null);

@Injectable()
export class Plans {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Ledgers) private readonly ledgers: Ledgers,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  async list(actor: StaffActor, today: Day = dayOf(new Date())): Promise<z.infer<typeof plansData>> {
    const { tx } = this.database;
    const values = await SettingValues.read(tx);
    const days = planDaysFrom(values);
    const endedSince = new Date(Date.parse(`${today}T00:00:00Z`) - ENDED_SHOWN_DAYS * 86_400_000);
    const found = await tx.paymentPlan.findMany({
      where: { OR: [{ status: { in: [...OPEN] } }, { status: { in: [...ENDED] }, endedAt: { gte: endedSince } }] },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        caseId: true,
        creditorId: true,
        totalCents: true,
        months: true,
        method: true,
        firstDueOn: true,
        status: true,
        thresholdMonths: true,
        version: true,
        createdAt: true,
        replacesId: true,
        acceptedAt: true,
        proposedAt: true,
        endedAt: true,
        cancelReason: true,
        installments: { orderBy: { number: 'asc' }, select: { number: true, dueOn: true, amountCents: true } },
        signatures: { select: { signedAt: true, signerName: true, codeChannel: true, signedDocumentId: true } },
        requester: { select: { firstName: true, lastName: true } },
        case: {
          select: {
            officerId: true,
            officer: { select: { firstName: true, lastName: true } },
            debtor: { select: { name: true, kind: true, siren: true } },
            creditor: { select: { name: true } },
          },
        },
      },
    });
    const ids = found.map((plan) => plan.id);
    // A plan replaced by « Modifier le plan » leaves the list: its new version says the day of the one it replaces.
    const replaced = new Set(
      (await tx.paymentPlan.findMany({ where: { replacesId: { in: ids } }, select: { replacesId: true } })).flatMap((plan) =>
        plan.replacesId ? [plan.replacesId] : [],
      ),
    );
    const previous = new Map(
      (
        await tx.paymentPlan.findMany({
          where: { id: { in: found.flatMap((plan) => (plan.replacesId ? [plan.replacesId] : [])) } },
          select: { id: true, createdAt: true },
        })
      ).map((plan) => [plan.id, dayOf(plan.createdAt)]),
    );
    const acts = new Set(
      (
        await tx.$queryRaw<
          { id: string }[]
        >`SELECT c.id FROM cases c WHERE c.id = ANY (${found.map((plan) => plan.caseId)}::uuid[]) AND app.can_act_on_case(c.officer_id)`
      ).map((row) => row.id),
    );
    const plans: PaymentPlan[] = [];
    const nextMonth = { from: `${planDates(1, today)[0]!.slice(0, 8)}01`, to: '' };
    nextMonth.to = `${planDates(2, today)[1]!.slice(0, 8)}01`;
    const stats = { active: 0, remaining: 0, nextMonth: 0, nextMonthCount: 0, due: 0, honored: 0, defaults: 0 };
    // The ledgers in two queries whatever the number of plans, read only for a plan that may have been paid: never before
    // its signature.
    const UNPAID = ['PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'EXPIRED', 'REFUSED'];
    const ledgers = await this.ledgers.readMany([...new Set(found.filter((plan) => !UNPAID.includes(plan.status)).map((plan) => plan.caseId))], today);
    for (const plan of found.filter((item) => item.status !== 'CANCELLED' || !replaced.has(item.id))) {
      const ledger = UNPAID.includes(plan.status) ? null : (ledgers.get(plan.caseId) ?? null);
      const since = dayText(plan.createdAt);
      const paid = (ledger?.counted ?? []).filter((entry) => entry.on >= since).reduce((sum, entry) => sum + entry.amount, 0);
      const { installments, left } = installmentStates(
        plan.installments.map((row) => ({ number: row.number, dueOn: dayText(row.dueOn), amount: row.amountCents })),
        paid,
        today,
      );
      const running = plan.status === 'ACTIVE' || plan.status === 'DEFAULT';
      // In default past the tolerance (17/12/2026), as the worker writes it each hour and the reminders read it: computed
      // here too, so that the list never waits for the worker.
      const state: PlanState = running ? (pastTolerance(installments, today, days.tolerance) ? 'DEFAULT' : 'ON_TRACK') : (plan.status as PlanState);
      if (running) {
        stats.active += 1;
        stats.remaining += left;
        if (state === 'DEFAULT') stats.defaults += 1;
        for (const row of installments) {
          if (row.date >= nextMonth.from && row.date < nextMonth.to && row.state !== 'PAID') {
            stats.nextMonth += row.amount;
            stats.nextMonthCount += 1;
          }
          if (row.date < today) {
            stats.due += 1;
            if (row.state === 'PAID') stats.honored += 1;
          }
        }
      }
      const { debtor, creditor } = plan.case;
      plans.push({
        id: plan.id,
        caseId: plan.caseId,
        debtor: debtor.name,
        identifier: debtor.kind === 'INDIVIDUAL' || !debtor.siren ? 'Particulier' : `SIREN ${spaced(debtor.siren)}`,
        creditorId: plan.creditorId,
        creditor: creditor.name,
        total: plan.totalCents,
        state,
        method: planMethod(plan.method),
        installments,
        canAct: acts.has(plan.caseId),
        // As app.discard_plan decides it: a plan signed or accepted is a proof, whatever became of it.
        canDelete: acts.has(plan.caseId) && DISCARDABLE_PLAN_STATES.includes(state) && !plan.acceptedAt && !plan.signatures.length && !replaced.has(plan.id),
        signature: plan.signatures[0]
          ? {
              signedAt: plan.signatures[0].signedAt.toISOString(),
              signer: plan.signatures[0].signerName,
              channel: plan.signatures[0].codeChannel === 'SMS' ? 'SMS' : 'EMAIL',
              signedDocumentId: plan.signatures[0].signedDocumentId,
            }
          : null,
        version: plan.version,
        officerId: plan.case.officerId,
        officer: name(plan.case.officer),
        replacesOn: plan.replacesId ? (previous.get(plan.replacesId) ?? null) : null,
        expiresOn: plan.status === 'WAITING_DEBTOR' && plan.proposedAt ? dayPlus(dayOf(plan.proposedAt), days.expiry) : null,
        endedOn: plan.endedAt && !running ? dayOf(plan.endedAt) : null,
        cancelReason: plan.status === 'CANCELLED' ? plan.cancelReason : null,
      });
    }
    const manager = actor.role === 'COLLECTION_MANAGER';
    const managerRequests: z.infer<typeof planRequest>[] =
      actor.role === 'CLAIMS_OFFICER'
        ? []
        : found
            .filter((plan) => plan.status === 'PENDING_MANAGER')
            .map((plan) => ({
              id: plan.id,
              kind: 'MANAGER' as const,
              caseId: plan.caseId,
              debtor: plan.case.debtor.name,
              creditor: plan.case.creditor.name,
              plan: `${formatCents(plan.totalCents)} en ${plan.months} mensualités de ${formatCents(plan.installments[0]?.amountCents ?? 0)} à partir du ${short(dayText(plan.firstDueOn))}`,
              origin: `Proposé par ${plan.requester.firstName} ${plan.requester.lastName} le ${short(dayText(plan.createdAt))}`,
              flag: `Au-delà de ${plan.thresholdMonths} mois`,
              tone: 'warning' as const,
              decision: null,
              version: plan.version,
              canAct: manager && acts.has(plan.caseId),
            }));
    return {
      plans,
      requests: [...managerRequests, ...(await this.debtorRequests(today))],
      canValidate: manager,
      thresholdMonths: firmThresholdOf(values),
      days,
      stats: {
        active: stats.active,
        remaining: stats.remaining,
        nextMonth: stats.nextMonth,
        nextMonthCount: stats.nextMonthCount,
        honored: stats.due === 0 ? 100 : Math.round((stats.honored / stats.due) * 100),
        defaults: stats.defaults,
      },
      simulation: await this.firstCandidate(),
    };
  }

  /**
   * The plans asked by debtors from their space (« Demander un échéancier », 17/12/2026), on the open cases the person
   * reads: shown in « Demandes à valider » until a plan is proposed on the case after the request. The message stays in
   * E-mails, where it is answered.
   */
  private async debtorRequests(today: Day): Promise<z.infer<typeof planRequest>[]> {
    const { tx } = this.database;
    const asked = await tx.portalMessage.findMany({
      where: { requestKind: 'PLAN', case: { closedOn: null, anonymizedAt: null } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        caseId: true,
        requestData: true,
        createdAt: true,
        case: { select: { officerId: true, debtor: { select: { name: true } }, creditor: { select: { name: true } } } },
      },
    });
    if (!asked.length) return [];
    const cases = [...new Set(asked.map((item) => item.caseId))];
    const plans = await tx.paymentPlan.findMany({ where: { caseId: { in: cases } }, select: { caseId: true, createdAt: true } });
    const acts = new Set(
      (await tx.$queryRaw<{ id: string }[]>`SELECT c.id FROM cases c WHERE c.id = ANY (${cases}::uuid[]) AND app.can_act_on_case(c.officer_id)`).map(
        (row) => row.id,
      ),
    );
    const seen = new Set<string>();
    return asked
      .filter((item) => !plans.some((plan) => plan.caseId === item.caseId && plan.createdAt >= item.createdAt))
      .filter((item) => !seen.has(item.caseId) && seen.add(item.caseId))
      .map((item) => {
        const facts = item.requestData as { months?: unknown } | null;
        const months = typeof facts?.months === 'number' ? facts.months : null;
        const day = dayOf(item.createdAt);
        return {
          id: item.id,
          kind: 'DEBTOR' as const,
          caseId: item.caseId,
          debtor: item.case.debtor.name,
          creditor: item.case.creditor.name,
          plan: months ? `Demande d’échéancier en ${months} mensualités` : 'Demande d’échéancier',
          origin: `Demandé par le débiteur depuis son espace le ${short(day)}${day < today ? '' : ' (aujourd’hui)'}`,
          flag: 'Demande du débiteur',
          tone: 'info' as const,
          decision: null,
          version: 1,
          canAct: acts.has(item.caseId),
        };
      });
  }

  /** The first case the person acts on with something to spread and no plan in progress: what the simulator opens with. */
  private async firstCandidate(): Promise<PlanSimulation | null> {
    const { tx } = this.database;
    const candidates = await tx.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM cases c
      WHERE app.can_act_on_case(c.officer_id) AND c.status NOT IN ('SETTLED', 'LOST', 'LITIGATION')
        AND NOT EXISTS (SELECT 1 FROM payment_plans p WHERE p.case_id = c.id AND p.status IN ('PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'ACTIVE', 'DEFAULT'))
        AND EXISTS (SELECT 1 FROM case_invoices i WHERE i.case_id = c.id AND i.principal_paid_cents < i.principal_cents)
      ORDER BY c.opened_on DESC, c.id LIMIT 1`;
    return candidates[0] ? this.simulation(candidates[0].id) : null;
  }

  async simulation(caseId: string): Promise<PlanSimulation> {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<{ debtor: string; creditor: string; can_act: boolean; of_director: boolean; threshold: number | null }[]>`
      SELECT d.name AS debtor, k.name AS creditor, app.can_act_on_case(c.officer_id) AS can_act, app.is_director(c.officer_id) AS of_director,
        app.plan_threshold(c.id) AS threshold
      FROM cases c JOIN debtors d ON d.id = c.debtor_id JOIN creditors k ON k.id = c.creditor_id WHERE c.id = ${caseId}::uuid`;
    if (!row) throw notFound();
    if (!row.can_act) throw forbidden();
    const ledger = await this.ledgers.read(caseId);
    if (!ledger) throw notFound();
    return {
      caseId,
      debtor: row.debtor,
      creditor: row.creditor,
      balance: balanceOf(ledger),
      ownedByDirector: row.of_director,
      // The months of the mandate of the creditor (17/12/2026), as PostgreSQL decides the approvals.
      thresholdMonths: row.threshold ?? 6,
    };
  }

  /** Asked by whoever acts on the case, for the balance shown in the confirmation; true when it already waits for its debtor. */
  async create(body: { caseId: string; months: number; method: 'CHEQUE' | 'TRANSFER'; expected: number }, today: Day = dayOf(new Date())): Promise<boolean> {
    const { tx } = this.database;
    const { dates, amounts } = await this.checked(body.caseId, body.months, body.expected, today);
    try {
      // Who must approve it is decided by PostgreSQL, from the mandate in force and the holder of the case.
      await tx.$queryRaw`SELECT app.ask_plan(${body.caseId}::uuid, ${body.method}::payment_method, ${body.expected}::integer, ${amounts}::integer[], ${dates}::date[])`;
    } catch (error) {
      if (takenIndex(error) === 'payment_plans_one_open') throw conflict('CHANGED');
      throw error;
    }
    return this.waitsForDebtor(body.caseId);
  }

  /** No approval was needed: the debtor may sign it. */
  private async waitsForDebtor(caseId: string): Promise<boolean> {
    return (await this.database.tx.paymentPlan.count({ where: { caseId, status: 'WAITING_DEBTOR' } })) > 0;
  }

  /** The case is acted on, its balance is the one confirmed, and it may still take a plan. */
  private async checked(caseId: string, months: number, expected: number, today: Day): Promise<{ dates: string[]; amounts: number[] }> {
    await this.simulation(caseId);
    await this.ledgers.lock(caseId);
    const ledger = await this.ledgers.read(caseId, today);
    if (!ledger || balanceOf(ledger) !== expected || expected === 0) throw conflict('CHANGED');
    if (['SETTLED', 'LOST', 'LITIGATION'].includes(ledger.status)) throw conflict('CASE_CLOSED');
    return { dates: planDates(months, today), amounts: splitPlan(expected, months) };
  }

  /** The plan of a case the person reads (404 otherwise), on a case they act on (403 otherwise: the Director reads only). */
  private async acted(id: string): Promise<string> {
    const plan = await this.database.tx.paymentPlan.findFirst({ where: { id }, select: { caseId: true } });
    if (!plan) throw notFound();
    await this.simulation(plan.caseId);
    return plan.caseId;
  }

  /**
   * « Modifier le plan » (17/12/2026): a new version on the balance of today, that replaces the open plan in the same
   * transaction; its approvals are those of any plan of its length. The plan changed since the screen: 409.
   */
  async revise(
    id: string,
    body: { months: number; method: 'CHEQUE' | 'TRANSFER'; expected: number; version: number },
    today: Day = dayOf(new Date()),
  ): Promise<{ caseId: string; proposed: boolean }> {
    const caseId = await this.acted(id);
    const { dates, amounts } = await this.checked(caseId, body.months, body.expected, today);
    await this.database.tx.$queryRaw`
      SELECT app.revise_plan(${id}::uuid, ${body.version}::integer, ${body.method}::payment_method, ${body.expected}::integer, ${amounts}::integer[], ${dates}::date[])`;
    return { caseId, proposed: await this.waitsForDebtor(caseId) };
  }

  /** « Annuler le plan » (17/12/2026): with its reason; PostgreSQL checks who acts and that nothing changed. */
  async cancel(id: string, body: { reason: string; version: number }): Promise<void> {
    await this.acted(id);
    await this.database.tx.$executeRaw`SELECT app.cancel_plan(${id}::uuid, ${body.version}::integer, ${body.reason})`;
  }

  /** « Supprimer » a plan never signed (19/12/2026): PostgreSQL checks who acts, its state and its version. */
  async discard(id: string, body: { version: number }): Promise<void> {
    await this.acted(id);
    await this.database.tx.$executeRaw`SELECT app.discard_plan(${id}::uuid, ${body.version}::integer)`;
  }

  /** The manager validates or refuses a long plan; PostgreSQL checks who decides, and that nothing changed since. */
  async decide(id: string, decision: 'APPROVED' | 'REFUSED', reason: string | undefined, version: number): Promise<void> {
    await this.database.tx.$executeRaw`SELECT app.decide_plan(${id}::uuid, ${decision}::plan_decision, ${reason ?? ''}, ${version}::integer)`;
  }
}
