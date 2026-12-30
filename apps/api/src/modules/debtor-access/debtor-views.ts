import { planMethod, PLAN_CODE_MINUTES, PLAN_CONSENT, type DebtorCase, type DebtorSession } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../platform/database/database';
import { ApiError, conflict, notFound } from '../../platform/errors/api-error';
import { userAgent } from '../../platform/http/context';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Storage } from '../../platform/storage/storage';
import { dayOf } from '../../platform/format';
import { dayText } from '../creditors/mandates';
import { EXTENSIONS } from '../documents/documents.service';
import { CONTENT_TYPES, type FileKind } from '../documents/file-type';
import { balanceOf, Ledgers, owedOf } from '../payments/ledger';
import { installmentStates } from '../payments/plans';
import { SettingValues } from '../settings/values';
import { PlanCodeCheck } from '../auth/plan-codes';
import { sealOf } from '../payments/plan-seal';
import { InternalKeys } from '../vault/internal-keys';

type Tone = DebtorCase['statusTone'];
const STATUS: Record<string, [string, Tone]> = {
  NEW: ['Paiement attendu', 'warning'],
  OVERDUE: ['Paiement attendu', 'warning'],
  REMINDER: ['Paiement attendu', 'warning'],
  FORMAL_NOTICE: ['Mise en demeure', 'danger'],
  PROMISE: ['Paiement annoncé', 'info'],
  PLAN: ['Échéancier', 'info'],
  DISPUTE: ['Contestation en cours', 'violet'],
  LITIGATION: ['Procédure en cours', 'danger'],
  SETTLED: ['Soldé', 'success'],
  LOST: ['Clos', 'neutral'],
};

/** What a debtor reads of their cases, with their own rights (PostgreSQL shows only theirs, once announced). */
@Injectable()
export class DebtorViews {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Ledgers) private readonly ledgers: Ledgers,
    @Inject(Storage) private readonly storage: Storage,
    @Inject(InternalKeys) private readonly keys: InternalKeys,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(PlanCodeCheck) private readonly codes: PlanCodeCheck,
  ) {}

  async session(debtorId: string): Promise<DebtorSession> {
    const { tx } = this.database;
    const debtor = await tx.debtor.findUnique({ where: { id: debtorId }, select: { name: true } });
    const cases = await tx.case.findMany({
      where: { closedOn: null },
      orderBy: { openedOn: 'asc' },
      select: { id: true, reference: true, status: true, creditor: { select: { name: true } } },
    });
    return {
      greeting: debtor?.name ?? '',
      debtor: debtor?.name ?? '',
      cases: await Promise.all(
        cases.map(async (item) => {
          const ledger = await this.ledgers.read(item.id, dayOf(new Date()), false, true);
          const [label, tone] = STATUS[item.status] ?? STATUS.OVERDUE!;
          return {
            id: item.id,
            reference: item.reference,
            creditor: item.creditor.name,
            balance: ledger ? balanceOf(ledger) : 0,
            statusLabel: label,
            statusTone: tone,
          };
        }),
      ),
    };
  }

  /** The last message of the case, and the answers of the team not read yet. */
  private async messages(id: string): Promise<Pick<DebtorCase, 'lastMessage' | 'unread'>> {
    const { tx } = this.database;
    const last = await tx.portalMessage.findFirst({
      where: { caseId: id },
      orderBy: { createdAt: 'desc' },
      select: { side: true, text: true, createdAt: true },
    });
    const unread = await tx.portalMessage.count({ where: { caseId: id, side: 'STAFF', readByDebtorAt: null } });
    return {
      lastMessage: last ? { who: last.side === 'DEBTOR' ? 'Vous' : 'Legarec', when: dayText(last.createdAt), text: last.text.slice(0, 200) } : null,
      unread,
    };
  }

  async detail(id: string): Promise<DebtorCase> {
    const { tx } = this.database;
    const today = dayOf(new Date());
    const found = await tx.case.findFirst({
      where: { id, closedOn: null },
      select: { id: true, reference: true, status: true, creditor: { select: { name: true } }, debtor: { select: { name: true, kind: true } } },
    });
    const ledger = found && (await this.ledgers.read(id, today, false, true));
    if (!found || !ledger) throw notFound();
    const owed = owedOf(ledger);
    const plan = await tx.paymentPlan.findFirst({
      where: { caseId: id, status: { in: ['WAITING_DEBTOR', 'ACTIVE', 'DEFAULT'] } },
      select: {
        id: true,
        status: true,
        acceptedAt: true,
        createdAt: true,
        totalCents: true,
        method: true,
        documentSha256: true,
        installments: { orderBy: { number: 'asc' }, select: { number: true, dueOn: true, amountCents: true } },
      },
    });
    const states = plan
      ? installmentStates(
          plan.installments.map((row) => ({ number: row.number, dueOn: dayText(row.dueOn), amount: row.amountCents })),
          ledger.counted.filter((entry) => entry.on >= dayText(plan.createdAt)).reduce((sum, entry) => sum + entry.amount, 0),
          today,
        ).installments
      : [];
    // Signed (question 449): who and when, and the signed PDF once the worker has written it.
    const signature = plan
      ? await tx.planSignature.findFirst({ where: { planId: plan.id }, select: { signerName: true, signedAt: true, signedDocumentId: true } })
      : null;
    const destinations =
      plan?.status === 'WAITING_DEBTOR' && plan.documentSha256
        ? await tx.$queryRaw<{ channel: 'SMS' | 'EMAIL'; destination: string }[]>`SELECT channel, destination FROM app.debtor_plan_destinations(${id}::uuid)`
        : [];
    const written = new Set(
      (await tx.receipt.findMany({ where: { caseId: id, documentId: { not: null } }, select: { id: true } })).map((receipt) => receipt.id),
    );
    const values = await SettingValues.read(tx);
    const firm = (field: string) => values.text('firm', 'cabinet', field);
    const [label, tone] = STATUS[found.status] ?? STATUS.OVERDUE!;
    const next = states.find((row) => row.state !== 'PAID');
    return {
      id: found.id,
      reference: found.reference,
      creditor: found.creditor.name,
      balance: balanceOf(ledger),
      statusLabel: label,
      statusTone: tone,
      debtor: found.debtor.name,
      officer: 'Le service recouvrement de Legarec',
      isIndividual: found.debtor.kind === 'INDIVIDUAL',
      principal: owed.principal,
      interest: owed.interest,
      indemnity: owed.fees,
      paid: ledger.payments.filter((payment) => payment.status !== 'BOUNCED').reduce((sum, payment) => sum + payment.amount, 0),
      invoices: ledger.invoices
        .filter((invoice) => invoice.principalLeft > 0)
        .map((invoice) => ({ id: invoice.id, number: invoice.number, reference: invoice.reference, dueOn: invoice.dueOn, amount: invoice.principalLeft })),
      payments: ledger.payments
        .filter((payment) => payment.status !== 'BOUNCED')
        .map((payment) => ({
          id: payment.id,
          amount: payment.amount,
          date: payment.receivedOn,
          method: payment.method,
          receiptId: payment.receiptId,
          receiptFile: payment.receiptId !== null && written.has(payment.receiptId),
        })),
      next: next ? { date: next.date, amount: next.amount } : null,
      ...(await this.messages(id)),
      // Proposed to the debtor, or accepted by it (question 76).
      plan:
        plan && (plan.acceptedAt || plan.status === 'WAITING_DEBTOR')
          ? {
              acceptedOn: plan.acceptedAt ? dayText(plan.acceptedAt) : null,
              total: plan.totalCents,
              method: planMethod(plan.method),
              fingerprint: plan.documentSha256,
              signedAt: signature ? signature.signedAt.toISOString() : null,
              signer: signature?.signerName ?? null,
              signedFile: Boolean(signature?.signedDocumentId),
              destinations: destinations.map((row) => ({ channel: row.channel, destination: row.destination })),
              installments: states.map((row) => ({
                number: row.number,
                dueOn: row.date,
                amount: row.amount,
                status: row.state === 'PAID' ? 'PAID' : row.state === 'MISSED' ? 'LATE' : row.date === today ? 'DUE' : 'UPCOMING',
              })),
            }
          : null,
      payment: {
        beneficiary: firm('holder'),
        iban: firm('iban'),
        bic: firm('bic'),
        reference: found.reference,
        chequeOrder: firm('chequePayee'),
        chequeAddress: firm('chequeAddress'),
      },
      contact: { phone: firm('phone'), hours: firm('hours') },
    };
  }

  /**
   * « Recevoir un code de signature » (question 449): a code asked by the debtor, exempt from the caps on contacts. Twenty
   * an hour from one network, five an hour for a plan (PostgreSQL); the worker draws it when it leaves.
   */
  async askCode(id: string, channel: 'SMS' | 'EMAIL'): Promise<{ destination: string; minutes: number }> {
    await this.limits.take({ name: 'plan-code', max: 20, seconds: 3600 });
    const [row] = await this.database.tx.$queryRaw<{ outcome: string; destination: string | null }[]>`
      SELECT * FROM app.debtor_plan_code(${id}::uuid, ${channel})`;
    if (row?.outcome === 'NO_CONTACT') throw conflict('NO_CONTACT');
    if (row?.outcome === 'TOO_MANY') throw new ApiError(429, 'TOO_MANY');
    return { destination: row!.destination!, minutes: PLAN_CODE_MINUTES };
  }

  /**
   * « Signer l'échéancier » (question 449): the code is checked first, in a transaction of its own (a wrong one stays
   * counted); then PostgreSQL writes the signature of the plan as it was read, and it is sealed in the same transaction.
   */
  async sign(debtorId: string, id: string, body: { code: string; signerName: string; fingerprint: string; total: number; months: number }): Promise<void> {
    await this.limits.take({ name: 'plan-signature', max: 30, seconds: 3600 });
    await this.codes.check(debtorId, id, body.code);
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<
      {
        id: string;
        plan_id: string;
        case_id: string;
        creditor_id: string;
        signer_name: string;
        signed_at: Date;
        ip: string | null;
        user_agent: string;
        code_channel: string;
        code_destination_masked: string;
        consent_text: string;
        consent_version: string;
        document_sha256: string;
        signer_phone: string | null;
      }[]
    >`SELECT * FROM app.debtor_sign_plan(${id}::uuid, ${body.fingerprint}, ${body.total}::integer, ${body.months}::integer, ${body.signerName.trim()},
        ${userAgent().slice(0, 300)}, ${PLAN_CONSENT.text}, ${PLAN_CONSENT.version})`;
    if (!row) throw notFound();
    const [key] = await this.keys.keys('PLAN_SEAL_KEY');
    const seal = sealOf(key!, {
      id: row.id,
      planId: row.plan_id,
      caseId: row.case_id,
      creditorId: row.creditor_id,
      signerName: row.signer_name,
      signedAt: row.signed_at,
      ip: row.ip,
      userAgent: row.user_agent,
      codeChannel: row.code_channel,
      codeDestinationMasked: row.code_destination_masked,
      consentText: row.consent_text,
      consentVersion: row.consent_version,
      documentSha256: row.document_sha256,
      signerPhone: row.signer_phone,
    });
    await tx.$executeRaw`SELECT app.seal_plan_signature(${row.id}::uuid, ${seal})`;
  }

  /** The signed PDF of the plan of this case: the plan and its « Certificat de signature ». */
  async signedFile(id: string): Promise<Buffer> {
    const signature = await this.database.tx.planSignature.findFirst({
      where: { caseId: id, signedDocumentId: { not: null } },
      orderBy: { signedAt: 'desc' },
      select: { signedDocumentId: true },
    });
    if (!signature?.signedDocumentId) throw notFound();
    return this.file(signature.signedDocumentId);
  }

  /** The PDF of the plan proposed or accepted on this case. */
  async planFile(id: string): Promise<Buffer> {
    const plan = await this.database.tx.paymentPlan.findFirst({
      where: { caseId: id, status: { in: ['WAITING_DEBTOR', 'ACTIVE', 'DEFAULT'] }, documentId: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { documentId: true },
    });
    if (!plan?.documentId) throw notFound();
    return this.file(plan.documentId);
  }

  /** The PDF of a receipt of this case. */
  async receiptFile(id: string, receiptId: string): Promise<Buffer> {
    const receipt = await this.database.tx.receipt.findFirst({ where: { id: receiptId, caseId: id }, select: { documentId: true } });
    if (!receipt?.documentId) throw notFound();
    return this.file(receipt.documentId);
  }

  /**
   * « Télécharger » of an invoice of this case (question 271): the copy attached to it, clean and without the access code,
   * checked by PostgreSQL. Its name is the number of the invoice alone, as the debtor already reads it.
   */
  async invoiceFile(id: string, invoiceId: string): Promise<{ bytes: Buffer; type: string; name: string }> {
    const [found] = await this.database.tx.$queryRaw<{ storage_key: string; kind: FileKind; number: string }[]>`
      SELECT storage_key, kind::text AS kind, number FROM app.debtor_invoice_file(${id}::uuid, ${invoiceId}::uuid)`;
    if (!found) throw notFound();
    const number = found.number.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/gu, '') || 'copie';
    return { bytes: await this.storage.read(found.storage_key), type: CONTENT_TYPES[found.kind], name: `facture-${number}.${EXTENSIONS[found.kind]}` };
  }

  /** Only a file shown to the debtor, on one of its open cases: PostgreSQL gives the key, never to the debtor itself. */
  private async file(documentId: string): Promise<Buffer> {
    const [found] = await this.database.tx.$queryRaw<{ storage_key: string }[]>`SELECT storage_key FROM app.debtor_file(${documentId}::uuid)`;
    if (!found) throw notFound();
    return this.storage.read(found.storage_key);
  }
}
