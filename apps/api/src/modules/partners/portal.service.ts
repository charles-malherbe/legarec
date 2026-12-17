import {
  claimDeadline,
  formatCents,
  type PlanApproval,
  type PortalCase,
  type portalCases,
  type portalDashboard,
  type portalDocuments,
  type PortalStatus,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { Database } from '../../platform/database/database';
import { Outbox } from '../../platform/queue/outbox';
import { Storage } from '../../platform/storage/storage';
import { EXTENSIONS } from '../documents/documents.service';
import { checkFile, CONTENT_TYPES, type FileKind } from '../documents/file-type';
import { ApiError, conflict, notFound } from '../../platform/errors/api-error';
import { dayOf, sizeText } from '../../platform/format';
import { dayText } from '../creditors/mandates';
import { installmentStates } from '../payments/plans';

/**
 * The name the creditor reads: the one it gave, else the one known; never on a case anonymized, though its debtor, who has
 * another case still open, keeps their name (forgotten with their last case).
 */
export const shownName = (row: { depositedName: string | null; anonymizedAt: Date | null; debtor: { name: string } }) =>
  row.anonymizedAt ? 'Débiteur anonymisé' : (row.depositedName ?? row.debtor.name);

const STATUS: Record<string, PortalStatus> = {
  NEW: 'NEW',
  OVERDUE: 'REMINDING',
  REMINDER: 'REMINDING',
  FORMAL_NOTICE: 'REMINDING',
  PROMISE: 'REMINDING',
  DISPUTE: 'REMINDING',
  PLAN: 'PLAN',
  LITIGATION: 'LITIGATION',
  SETTLED: 'SETTLED',
  LOST: 'LOST',
};
/** What the creditor reads of the state of a plan (17/12/2026). */
const PLAN_STATES: Partial<Record<string, NonNullable<PortalCase['plan']>['state']>> = {
  WAITING_CREDITOR: 'WAITING_CREDITOR',
  WAITING_DEBTOR: 'WAITING_DEBTOR',
  ACTIVE: 'ON_TRACK',
  DEFAULT: 'DEFAULT',
  DONE: 'DONE',
};
const MONTHS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const short = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

/** What a creditor reads of its cases: PostgreSQL shows its own only, and their history only where it is marked for it. */
@Injectable()
export class PortalService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Storage) private readonly storage: Storage,
    @Inject(Outbox) private readonly outbox: Outbox,
  ) {}

  private async rows() {
    return this.database.tx.case.findMany({
      orderBy: { openedOn: 'desc' },
      select: {
        id: true,
        reference: true,
        status: true,
        externalReference: true,
        openedOn: true,
        closedOn: true,
        depositedName: true,
        anonymizedAt: true,
        debtor: { select: { name: true } },
        invoices: { select: { principalCents: true } },
        payments: { select: { amountCents: true, status: true, receivedOn: true } },
        events: { orderBy: { occurredAt: 'desc' }, take: 20, select: { id: true, title: true, occurredAt: true, tone: true } },
        // The notices told to the case and not lifted (question 346): PostgreSQL gives those of its own cases only.
        insolvencies: {
          where: { liftedAt: null },
          select: { notice: { select: { kind: true, nature: true, judgedOn: true, publishedOn: true } } },
        },
        // The plan its debtor signed online (question 450): what the creditor may read of it, never the address nor the browser.
        planSignatures: { orderBy: { signedAt: 'desc' }, take: 1, select: { signerName: true, signedAt: true, signedDocumentId: true } },
        // The plan it follows (17/12/2026): PostgreSQL shows it those it agrees to, proposed, running, in default or paid.
        plans: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            status: true,
            totalCents: true,
            method: true,
            createdAt: true,
            installments: { orderBy: { number: 'asc' }, select: { number: true, dueOn: true, amountCents: true } },
          },
        },
      },
    });
  }

  /**
   * The plan of a case, read only (17/12/2026): its installments filled by the payments received since it was made, cheques
   * returned unpaid apart, as Échéanciers fills them; its default and its end as the worker wrote them each hour.
   */
  private planOf(row: Awaited<ReturnType<PortalService['rows']>>[number]): PortalCase['plan'] {
    const [plan] = row.plans;
    if (!plan || row.anonymizedAt) return null;
    const state = PLAN_STATES[plan.status];
    if (!state) return null;
    const since = dayText(plan.createdAt);
    const paid = row.payments
      .filter((payment) => payment.status !== 'BOUNCED' && dayText(payment.receivedOn) >= since)
      .reduce((sum, payment) => sum + payment.amountCents, 0);
    const { installments } = installmentStates(
      plan.installments.map((item) => ({ number: item.number, dueOn: dayText(item.dueOn), amount: item.amountCents })),
      paid,
      dayOf(new Date()),
    );
    return { state, total: plan.totalCents, method: plan.method, installments };
  }

  /** The signed PDFs this creditor reads: shared with it by app.share_signed_plan, on its own cases (policy `partner_read`). */
  private async sharedOf(rows: Awaited<ReturnType<PortalService['rows']>>): Promise<Set<string>> {
    const ids = rows.flatMap((row) => row.planSignatures.flatMap((signature) => (signature.signedDocumentId ? [signature.signedDocumentId] : [])));
    if (!ids.length) return new Set();
    const shared = await this.database.tx.document.findMany({ where: { id: { in: ids } }, select: { id: true } });
    return new Set(shared.map((document) => document.id));
  }

  /**
   * The collective procedure of the debtor of an open case, as the creditor reads it (question 346): the latest notice told
   * and not lifted, and the day the claim is declared before after the latest opening among them.
   */
  private insolvencyOf(row: Awaited<ReturnType<PortalService['rows']>>[number]): PortalCase['insolvency'] {
    if (row.closedOn || row.anonymizedAt) return null;
    const notices = row.insolvencies
      .map(({ notice }) => ({ ...notice, publishedOn: dayText(notice.publishedOn), judgedOn: notice.judgedOn ? dayText(notice.judgedOn) : null }))
      .toSorted((a, b) => b.publishedOn.localeCompare(a.publishedOn));
    const [latest] = notices;
    if (!latest) return null;
    return {
      kind: latest.kind,
      nature: latest.nature,
      judgedOn: latest.judgedOn,
      publishedOn: latest.publishedOn,
      claimDeadline: notices.map((notice) => claimDeadline(notice)).find((day) => day !== null) ?? null,
    };
  }

  private caseOf(row: Awaited<ReturnType<PortalService['rows']>>[number], shared: Set<string>): PortalCase {
    const recovered = row.payments.filter((payment) => payment.status !== 'BOUNCED').reduce((sum, payment) => sum + payment.amountCents, 0);
    const [last] = row.events;
    return {
      id: row.id,
      status: STATUS[row.status] ?? 'REMINDING',
      // The name it gave, when it deposited the claim: never the one the firm knows from elsewhere.
      debtor: shownName(row),
      externalReference: row.externalReference ?? '—',
      reference: row.reference,
      invoices: plural(row.invoices.length, 'facture'),
      entrusted: row.invoices.reduce((sum, invoice) => sum + invoice.principalCents, 0),
      recovered,
      last: last ? `${last.title} · ${short(dayOf(last.occurredAt))}` : 'Dossier ouvert',
      steps: row.events.map((event) => ({ title: event.title, date: dayOf(event.occurredAt) })),
      insolvency: this.insolvencyOf(row),
      signedPlan: this.signedPlanOf(row, shared),
      plan: this.planOf(row),
    };
  }

  private signedPlanOf(row: Awaited<ReturnType<PortalService['rows']>>[number], shared: Set<string>): PortalCase['signedPlan'] {
    const [signature] = row.planSignatures;
    if (!signature || row.anonymizedAt) return null;
    const document = signature.signedDocumentId && shared.has(signature.signedDocumentId) ? signature.signedDocumentId : null;
    return { signedAt: signature.signedAt.toISOString(), signer: signature.signerName, document };
  }

  async cases(): Promise<z.infer<typeof portalCases>> {
    const rows = await this.rows();
    const shared = await this.sharedOf(rows);
    const items = rows.map((row) => this.caseOf(row, shared));
    const counts: Record<string, number> = {};
    for (const item of items) counts[item.status] = (counts[item.status] ?? 0) + 1;
    return { items, counts };
  }

  async detail(id: string): Promise<PortalCase> {
    const row = (await this.rows()).find((item) => item.id === id);
    if (!row) throw notFound();
    return this.caseOf(row, await this.sharedOf([row]));
  }

  /** The plans that wait for the creditor, and those it decided lately. */
  private async approvals(): Promise<PlanApproval[]> {
    const plans = await this.database.tx.paymentPlan.findMany({
      where: { status: { in: ['WAITING_CREDITOR', 'WAITING_DEBTOR', 'ACTIVE'] }, approvals: { some: { step: 'CREDITOR' } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        caseId: true,
        months: true,
        totalCents: true,
        firstDueOn: true,
        status: true,
        thresholdMonths: true,
        installments: { orderBy: { number: 'asc' }, take: 1, select: { amountCents: true } },
        approvals: { where: { step: 'CREDITOR' }, select: { decision: true, decidedAt: true } },
        case: { select: { reference: true, depositedName: true, anonymizedAt: true, debtor: { select: { name: true } } } },
      },
    });
    const recent = Date.now() - 30 * 86_400_000;
    return plans
      .filter((plan) => plan.approvals[0]?.decision === 'PENDING' || (plan.approvals[0]?.decidedAt?.getTime() ?? 0) > recent)
      .map((plan) => ({
        id: plan.id,
        caseId: plan.caseId,
        debtor: shownName(plan.case),
        reference: plan.case.reference,
        months: plan.months,
        installment: plan.installments[0]?.amountCents ?? 0,
        total: plan.totalCents,
        firstOn: dayText(plan.firstDueOn),
        reason: `Plan de ${plan.months} mois, au-delà des ${plan.thresholdMonths} mois prévus sans votre accord`,
        status: plan.approvals[0]?.decision === 'APPROVED' ? 'ACCEPTED' : plan.approvals[0]?.decision === 'REFUSED' ? 'REFUSED' : 'PENDING',
      }));
  }

  async dashboard(): Promise<z.infer<typeof portalDashboard>> {
    const rows = await this.rows();
    const year = dayOf(new Date()).slice(0, 4);
    const thisMonth = dayOf(new Date()).slice(0, 7);
    const ofYear = rows.filter((row) => dayText(row.openedOn).startsWith(year));
    const entrusted = ofYear.reduce((sum, row) => sum + row.invoices.reduce((total, invoice) => total + invoice.principalCents, 0), 0);
    const live = rows.flatMap((row) => row.payments.filter((payment) => payment.status !== 'BOUNCED'));
    const recovered = live.reduce((sum, payment) => sum + payment.amountCents, 0);
    const recoveredOfYear = ofYear
      .flatMap((row) => row.payments.filter((payment) => payment.status !== 'BOUNCED'))
      .reduce((sum, payment) => sum + payment.amountCents, 0);
    const lastMonth = live.filter((payment) => dayText(payment.receivedOn).startsWith(thisMonth)).reduce((sum, payment) => sum + payment.amountCents, 0);
    const rate = entrusted ? Math.round((recoveredOfYear / entrusted) * 100) : null;
    const debtors = new Set(ofYear.map((row) => row.debtor.name)).size;
    const invoices = ofYear.reduce((sum, row) => sum + row.invoices.length, 0);
    const statuses = new Map<PortalStatus, number>();
    for (const row of rows) statuses.set(STATUS[row.status] ?? 'REMINDING', (statuses.get(STATUS[row.status] ?? 'REMINDING') ?? 0) + 1);
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, index) => {
      const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + index, 1));
      const key = at.toISOString().slice(0, 7);
      return {
        label: MONTHS[at.getUTCMonth()]!,
        amount: live.filter((payment) => dayText(payment.receivedOn).startsWith(key)).reduce((sum, payment) => sum + payment.amountCents, 0),
      };
    });
    const activity = rows
      .flatMap((row) => row.events.map((event) => ({ ...event, who: shownName(row) })))
      .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
      .slice(0, 6)
      .map((event) => ({
        id: event.id,
        who: event.who,
        what: event.title.charAt(0).toLowerCase() + event.title.slice(1),
        when: short(dayOf(event.occurredAt)),
        tone: (event.tone === 'success' || event.tone === 'warning' || event.tone === 'danger' ? event.tone : 'info') as
          'success' | 'warning' | 'danger' | 'info',
      }));
    return {
      kpis: [
        {
          label: `Montant confié en ${year}`,
          value: formatCents(entrusted, { decimals: 'never' }),
          hint: `${plural(invoices, 'facture')} · ${plural(debtors, 'débiteur')}`,
        },
        {
          label: 'Montant recouvré',
          value: formatCents(recovered, { decimals: 'never' }),
          hint: `dont ${formatCents(lastMonth, { decimals: 'never' })} ce mois-ci`,
        },
        {
          label: 'Taux de recouvrement',
          value: rate === null ? '—' : `${rate} %`,
          hint: `sur les dossiers ouverts en ${year}`,
          // Nothing entrusted this year: no rate, so no gauge.
          ...(rate === null ? {} : { percent: rate }),
        },
      ],
      statuses: [...statuses].map(([status, count]) => ({ status, count })),
      months,
      activity,
      approvals: await this.approvals(),
    };
  }

  /**
   * « Relevés et rapports »: the files that exist and that the team shared with this creditor, on its own cases (policy
   * `partner_read` of `documents`; a file it sent itself and that waits for its claim has no case and is not one of them).
   * Monthly reports and the signed mandate have no file yet (question 198): none is made up. The statements are made on
   * demand, from Reversements (question 197).
   */
  async documents(): Promise<z.infer<typeof portalDocuments>> {
    const rows = await this.database.tx.document.findMany({
      where: { caseId: { not: null } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 200,
      select: { id: true, kind: true, title: true, sizeBytes: true, case: { select: { reference: true } } },
    });
    return {
      items: rows.map((row) => {
        const extension = row.kind === 'JPEG' ? 'JPG' : row.kind;
        return {
          id: row.id,
          name: row.title,
          meta: [extension, sizeText(row.sizeBytes), row.case ? `dossier ${row.case.reference}` : null].filter(Boolean).join(' · '),
          extension,
          // Shared only once analysed clean and without any access code: `app.partner_file` checks it again (question 199).
          available: true,
        };
      }),
    };
  }

  /** A file shared with this creditor, under a neutral name: PostgreSQL gives the key, never to the creditor itself. */
  async file(id: string): Promise<{ bytes: Buffer; type: string; name: string }> {
    const [found] = await this.database.tx.$queryRaw<{ storage_key: string; kind: FileKind }[]>`
      SELECT storage_key, kind::text AS kind FROM app.partner_file(${id}::uuid)`;
    if (!found) throw notFound();
    return { bytes: await this.storage.read(found.storage_key), type: CONTENT_TYPES[found.kind], name: `document.${EXTENSIONS[found.kind]}` };
  }

  async decide(id: string, accepted: boolean, reason: string | undefined): Promise<void> {
    // Checked again by PostgreSQL.
    if (!accepted && !reason?.trim()) throw new ApiError(422, 'REASON_REQUIRED');
    await this.database.tx.$executeRaw`SELECT app.creditor_decide_plan(${id}::uuid, ${accepted}, ${reason ?? ''})`;
  }

  /**
   * A claim deposited by the creditor: it waits for the Director or the manager, who opens it as a case held by nobody, or
   * refuses it (question 155). PostgreSQL checks everything again; what the creditor gives of the debtor is not verified.
   */
  async deposit(body: {
    debtor: string;
    siret: string;
    email: string;
    phone: string;
    address: string;
    invoices: unknown[];
    attachments: string[];
    otherEmails?: string[];
    otherPhones?: string[];
  }): Promise<void> {
    const [row] = await this.database.tx.$queryRaw<{ outcome: string }[]>`
      SELECT outcome FROM app.creditor_deposit(${body.debtor}, ${body.siret.replace(/\s/gu, '')}, ${body.address}, ${body.email}, ${body.phone},
        ${JSON.stringify(body.invoices)}::jsonb, ${body.attachments}::uuid[], ${body.otherEmails ?? []}::text[], ${body.otherPhones ?? []}::text[])`;
    switch (row?.outcome) {
      // Waiting for the team before it becomes a case (question 155): the creditor is told nothing more.
      case 'DEPOSITED':
        return;
      case 'NO_MANDATE':
      case 'CASE_EXISTS':
        throw conflict(row.outcome);
      case 'TOO_MANY':
        throw new ApiError(429, 'TOO_MANY');
      default:
        throw conflict('CHANGED');
    }
  }

  /** A file of the creditor: real type checked, analysed before anyone reads it, kept until its claim takes it. */
  async upload(bytes: Uint8Array, declared: string): Promise<{ id: string }> {
    const kind = checkFile(bytes, declared);
    if (!kind) throw new ApiError(415, 'REFUSED');
    const stored = await this.storage.put(bytes);
    const id = randomUUID();
    try {
      await this.database.tx
        .$executeRaw`SELECT app.creditor_upload(${id}::uuid, ${kind}::document_kind, ${stored.key}, ${stored.size}::integer, ${stored.sha256})`;
      await this.outbox.add({ queue: 'documents', name: 'scan-document', payload: { document: id } });
    } catch (error) {
      await this.storage.remove(stored.key);
      throw error;
    }
    return { id };
  }
}
