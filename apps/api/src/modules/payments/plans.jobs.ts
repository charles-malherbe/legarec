import { contactHours, formatCents } from '@legarec/contracts';
import { PaymentPlan, renderPage, SignedPlan } from '@legarec/documents';
import { createElement } from 'react';
import type { Transaction } from '../../platform/database/database';
import { charteAssets } from '../../platform/pdf/charte';
import { FirmIncomplete, PLACEHOLDER, type PdfRenderer } from '../../platform/pdf/pdf';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import { dayOf, timeOf } from '../../platform/format';
import { isInsolvent } from '../insolvency/insolvency';
import { capOf, capPeriod, LAST_PROMISE, promisedUntil, suspensionOf } from '../reminders/contact-rules';
import type { Storage } from '../../platform/storage/storage';
import { firmLine } from '../settings/firm-line';
import { SettingValues } from '../settings/values';
import { certificateFingerprint } from './plan-seal';
import { signedAtText } from './plan-signatures.jobs';

const day = (value: Date) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(value);
const euros = (cents: number) => formatCents(cents, { decimals: 'always' });

/**
 * Both means of payment (model of the cabinet, 29/12/2026). The one of the plan as it is: a value between brackets refuses the
 * PDF; the other is left out until its values are typed.
 */
function paymentOf(values: SettingValues, transfer: boolean) {
  const text = (field: string, own: boolean) => {
    const value = values.text('firm', 'cabinet', field);
    return !own && PLACEHOLDER.test(value) ? '' : value;
  };
  return {
    holder: text('holder', transfer),
    iban: text('iban', transfer),
    bic: text('bic', transfer),
    chequePayee: text('chequePayee', !transfer),
    chequeAddress: text('chequeAddress', !transfer),
  };
}

/**
 * The PDF of a plan, once it waits for its debtor: what the debtor reads and accepts in its space (question 76), and whose
 * fingerprint is kept with its agreement. Values of the firm still between brackets: it waits, as the receipt does.
 */
/** `templates`: the folder `templates/pdf`, next to the sources as to the built programs. */
export const planJobs = (storage: Storage, pdf: PdfRenderer, templates: string): Record<string, JobDefinition> => {
  const assets = charteAssets(templates);
  return {
    'plan-pdf': {
      // The team asks for a plan; the creditor's agreement makes a long one come to the debtor; plans already waiting at the
      // migration were queued by the application.
      from: ['STAFF', 'CREDITOR', 'SYSTEM'],
      repeatable: true,
      run: async ({ payload, authorize }) => {
        const id = String(payload.plan);
        const seen = async (tx: Transaction) => (await tx.paymentPlan.count({ where: { id } })) === 1;
        const asApplication = await authorize(seen);
        const facts = await asApplication(async (tx) => {
          const plan = await tx.paymentPlan.findUnique({
            where: { id },
            select: {
              status: true,
              documentId: true,
              caseId: true,
              creditorId: true,
              createdAt: true,
              totalCents: true,
              method: true,
              installments: { orderBy: { number: 'asc' }, select: { number: true, dueOn: true, amountCents: true } },
              case: { select: { reference: true, debtor: { select: { name: true, siren: true } }, creditor: { select: { name: true, siren: true } } } },
            },
          });
          return plan && { plan, values: await SettingValues.read(tx) };
        });
        if (!facts) throw new GiveUp('UNKNOWN_PLAN');
        const { plan, values } = facts;
        // Already written, or no longer proposed (accepted, refused, cancelled in the meantime): nothing to write.
        if (plan.documentId || plan.status !== 'WAITING_DEBTOR') return;
        const count = plan.installments.length;
        const data = {
          firm: firmLine(values),
          creditor: { name: plan.case.creditor.name, siren: plan.case.creditor.siren ?? undefined },
          debtor: { name: plan.case.debtor.name, siren: plan.case.debtor.siren ?? undefined },
          case: { reference: plan.case.reference },
          date: day(plan.createdAt),
          plan: { total: euros(plan.totalCents), count, transfer: plan.method === 'TRANSFER' },
          installments: plan.installments.map((row) => ({ number: `${row.number}/${count}`, dueOn: day(row.dueOn), amount: euros(row.amountCents) })),
          payment: paymentOf(values, plan.method === 'TRANSFER'),
        };
        const html = renderPage(createElement(PaymentPlan, { data, assets }));
        let bytes: Buffer;
        try {
          bytes = await pdf.render(html);
        } catch (error) {
          if (error instanceof FirmIncomplete) throw new TryLater('FIRM_INCOMPLETE');
          throw error;
        }
        const stored = await storage.put(bytes);
        try {
          await asApplication(async (tx) => {
            const document = await tx.document.create({
              data: {
                caseId: plan.caseId,
                creditorId: plan.creditorId,
                category: 'PAYMENT_PLAN',
                kind: 'PDF',
                title: `Échéancier ${plan.case.reference}`,
                originalName: `echeancier-${plan.case.reference}.pdf`,
                storageKey: stored.key,
                sizeBytes: stored.size,
                sha256: stored.sha256,
                source: 'GENERATED',
                visibleToDebtor: true,
                scanStatus: 'CLEAN',
                scannedAt: new Date(),
              },
              select: { id: true },
            });
            // Once, and only while it is proposed: the debtor accepts this file and no other.
            const { count: written } = await tx.paymentPlan.updateMany({
              where: { id, documentId: null, status: 'WAITING_DEBTOR' },
              data: { documentId: document.id, documentSha256: stored.sha256 },
            });
            if (!written) throw new GiveUp('ALREADY_WRITTEN');
          });
        } catch (error) {
          await storage.remove(stored.key);
          if (error instanceof GiveUp && error.code === 'ALREADY_WRITTEN') return;
          throw error;
        }
      },
    },
    // « Signer l'échéancier » (question 449): the plan as proposed, then its « Certificat de signature », written once after
    // the signature; then the confirmation to the debtor, the PDF joined.
    'plan-signed': {
      from: ['DEBTOR'],
      repeatable: true,
      run: async ({ payload, authorize }) => {
        const id = typeof payload.signature === 'string' ? payload.signature : '';
        const seen = async (tx: Transaction) => (await tx.planSignature.count({ where: { id } })) === 1;
        const asApplication = await authorize(seen);
        const facts = await asApplication(async (tx) => {
          const signature = await tx.planSignature.findUnique({
            where: { id },
            select: {
              id: true,
              planId: true,
              caseId: true,
              creditorId: true,
              signerName: true,
              signedAt: true,
              userAgent: true,
              codeChannel: true,
              codeDestinationMasked: true,
              consentText: true,
              consentVersion: true,
              documentSha256: true,
              signerPhone: true,
              seal: true,
              signedDocumentId: true,
              plan: {
                select: {
                  createdAt: true,
                  totalCents: true,
                  method: true,
                  installments: { orderBy: { number: 'asc' }, select: { number: true, dueOn: true, amountCents: true } },
                  case: { select: { reference: true, debtor: { select: { name: true, siren: true } }, creditor: { select: { name: true, siren: true } } } },
                },
              },
            },
          });
          if (!signature) return null;
          // The address as PostgreSQL writes it, the same text as the seal reads.
          const [address] = await tx.$queryRaw<{ ip: string | null }[]>`SELECT host(ip) AS ip FROM plan_signatures WHERE id = ${id}::uuid`;
          return { signature, ip: address?.ip ?? null, values: await SettingValues.read(tx) };
        });
        if (!facts) throw new GiveUp('UNKNOWN_SIGNATURE');
        const { signature, ip, values } = facts;
        // Already written: nothing more. Not sealed yet: the request that signed is not over.
        if (signature.signedDocumentId) return;
        if (!signature.seal) throw new TryLater('NOT_SEALED');
        const { plan } = signature;
        const count = plan.installments.length;
        const data = {
          firm: firmLine(values),
          creditor: { name: plan.case.creditor.name, siren: plan.case.creditor.siren ?? undefined },
          debtor: { name: plan.case.debtor.name, siren: plan.case.debtor.siren ?? undefined },
          case: { reference: plan.case.reference },
          date: day(plan.createdAt),
          plan: { total: euros(plan.totalCents), count, transfer: plan.method === 'TRANSFER' },
          installments: plan.installments.map((row) => ({ number: `${row.number}/${count}`, dueOn: day(row.dueOn), amount: euros(row.amountCents) })),
          payment: paymentOf(values, plan.method === 'TRANSFER'),
          signature: {
            signer: signature.signerName,
            signedAt: signedAtText(signature.signedAt),
            signedAtUtc: signature.signedAt.toISOString(),
            channelLabel: signature.codeChannel === 'SMS' ? 'par SMS' : 'par e-mail',
            destination: signature.codeDestinationMasked,
            ip: ip ?? 'non relevée',
            userAgent: signature.userAgent || 'non relevé',
            consentText: signature.consentText,
            consentVersion: day(new Date(`${signature.consentVersion}T00:00:00Z`)),
            documentSha256: signature.documentSha256,
            certificate: certificateFingerprint({ ...signature, ip }),
            seal: Buffer.from(signature.seal).toString('hex'),
          },
        };
        const html = renderPage(createElement(SignedPlan, { data, assets }));
        let bytes: Buffer;
        try {
          bytes = await pdf.render(html);
        } catch (error) {
          if (error instanceof FirmIncomplete) throw new TryLater('FIRM_INCOMPLETE');
          throw error;
        }
        const stored = await storage.put(bytes);
        try {
          await asApplication(async (tx) => {
            const document = await tx.document.create({
              data: {
                caseId: signature.caseId,
                creditorId: signature.creditorId,
                category: 'PAYMENT_PLAN',
                kind: 'PDF',
                title: `Échéancier signé ${plan.case.reference}`,
                originalName: `echeancier-signe-${plan.case.reference}.pdf`,
                storageKey: stored.key,
                sizeBytes: stored.size,
                sha256: stored.sha256,
                source: 'GENERATED',
                visibleToDebtor: true,
                scanStatus: 'CLEAN',
                scannedAt: new Date(),
              },
              select: { id: true },
            });
            const { count: written } = await tx.planSignature.updateMany({ where: { id, signedDocumentId: null }, data: { signedDocumentId: document.id } });
            if (!written) throw new GiveUp('ALREADY_WRITTEN');
            // Shared with the creditor of the case at once (question 450): it reads it in its portal.
            await tx.$executeRaw`SELECT app.share_signed_plan(${id}::uuid)`;
            await tx.$queryRaw`SELECT app.enqueue('email', 'plan-signed-email', ${JSON.stringify({ signature: id })}::jsonb, ${`plan-signed-email:${id}`}, NULL::timestamptz)`;
          });
        } catch (error) {
          await storage.remove(stored.key);
          if (error instanceof GiveUp && error.code === 'ALREADY_WRITTEN') return;
          throw error;
        }
      },
    },
  };
};

/** What the follow-up of the plans did in one run (17/12/2026). */
export interface PlansFollowUp {
  defaulted: number;
  resumed: number;
  done: number;
  expired: number;
  queued: number;
  refused: number;
}

/**
 * Each hour, by the worker (17/12/2026): what the plans become (`app.follow_plans`: in default past the tolerance, on track
 * again once caught up, done once paid, expired when not signed), then the e-mails of the installments due now, through
 * the line and the task of every reminder: never during a maintenance, never outside the hours of the firm (the next run
 * takes them), never on a case suspended (collective procedure, dispute, litigation, promise of payment until its day),
 * never before the first letter, within the cap of the debtor, once per installment.
 */
export async function followPlans(asWorker: Run, maintenanceOn: () => Promise<boolean>, now: () => Date = () => new Date()): Promise<PlansFollowUp> {
  const [changed] = await asWorker(
    (tx) => tx.$queryRaw<{ defaulted: number; resumed: number; done: number; expired: number }[]>`SELECT * FROM app.follow_plans()`,
  );
  // A promise whose day has passed no longer holds (02/01/2027): its invoices take back the status they had without it.
  await asWorker((tx) => tx.$queryRaw`SELECT app.end_passed_promises()`);
  const outcome: PlansFollowUp = { defaulted: 0, resumed: 0, done: 0, expired: 0, ...changed, queued: 0, refused: 0 };
  if (await maintenanceOn()) return outcome;
  const moment = now();
  const today = dayOf(moment);
  const rules = await asWorker(async (tx) => {
    const settings = await SettingValues.read(tx);
    const relances = (field: string) => settings.text('firm', 'relances', field);
    if (contactHours(relances).outsideHours('EMAIL', today, timeOf(moment))) return null;
    return { cap: capOf('EMAIL', relances).cap, period: capPeriod('EMAIL', today) };
  });
  if (!rules) return outcome;
  const due = await asWorker(
    (tx) => tx.$queryRaw<{ installment_id: string; case_id: string; kind: 'REMINDER' | 'MISSED' }[]>`
    SELECT installment_id, case_id, kind FROM app.installment_notices_due()`,
  );
  for (const item of due) {
    const refusal = await asWorker(async (tx) => {
      const found = await tx.case.findFirst({
        where: { id: item.case_id, closedOn: null, anonymizedAt: null },
        select: {
          status: true,
          firstLetterReference: true,
          firstLetterOn: true,
          calls: LAST_PROMISE,
          contacts: {
            where: { kind: 'EMAIL', status: { not: 'INVALID' } },
            select: { id: true },
            orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
            take: 1,
          },
        },
      });
      if (!found) return 'CASE_CLOSED';
      // Its own plan suspends nothing; a collective procedure, a dispute or a promise of payment until its day do.
      const suspended = suspensionOf(found.status, 0, promisedUntil(found.calls, today), await isInsolvent(tx, item.case_id));
      if (suspended) return suspended;
      if (!found.firstLetterReference || !found.firstLetterOn) return 'NO_FIRST_LETTER';
      const contact = found.contacts[0];
      if (!contact) return 'NO_EMAIL';
      const [from, to] = rules.period;
      const [row] = await tx.$queryRaw<{ refusal: string | null }[]>`
        SELECT app.queue_installment_notice(${item.installment_id}::uuid, ${item.kind}, ${contact.id}::uuid, ${rules.cap}::integer, ${from}::date, ${to}::date) AS refusal`;
      return row?.refusal ?? null;
    });
    if (refusal) outcome.refused += 1;
    else outcome.queued += 1;
  }
  return outcome;
}
