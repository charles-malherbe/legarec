import { formatCents, PORTAL_PLAN_STATE_LABELS } from '@legarec/contracts';
import { CreditorFile, renderPage, type CreditorFileData } from '@legarec/documents';
import { createElement } from 'react';
import type { Transaction } from '../../platform/database/database';
import { dayOf } from '../../platform/format';
import { charteAssets } from '../../platform/pdf/charte';
import { FirmIncomplete, type PdfRenderer } from '../../platform/pdf/pdf';
import { GiveUp } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../../platform/queue/jobs';
import type { Storage } from '../../platform/storage/storage';
import { codesOfSender, withoutCodes } from '../debtor-access/code-out';
import { caseStatementView } from '../emails/case-statement';
import { PLAN_STATES, PORTAL_PLAN_SELECT, portalPlan } from '../partners/portal-plan';
import { shownName } from '../partners/portal.service';
import { ledgerIn, type Ledger } from '../payments/ledger';
import { SettingValues } from '../settings/values';
import type { Vault } from '../vault/vault';
import { commentsDigest } from './creditor-files';

const FIRM_FIELDS = ['name', 'address', 'phone', 'siren'] as const;
/** And its e-mail, printed once typed, never required. */
type Firm = Record<(typeof FIRM_FIELDS)[number], string> & { email?: string };
/** Lines of the history printed at most, the latest kept. */
const STEPS = 200;
const INSTALLMENTS = { PAID: 'Payée', MISSED: 'Impayée', UPCOMING: 'À venir' } as const;
const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const money = (cents: number) => formatCents(cents, { decimals: 'always' });

/** What the author reads of the case, for its creditor: only what the creditor already sees, and the comments chosen. */
async function factsOf(tx: Transaction, caseId: string, commentIds: string[], today: string) {
  const ledger = await ledgerIn(tx, caseId, today);
  const found = await tx.case.findFirst({
    where: { id: caseId, anonymizedAt: null },
    select: {
      reference: true,
      depositedName: true,
      anonymizedAt: true,
      debtor: { select: { name: true } },
      creditor: { select: { name: true } },
      payments: { select: { status: true, receivedOn: true, amountCents: true } },
      plans: {
        where: { status: { in: Object.keys(PLAN_STATES) as (keyof typeof PLAN_STATES)[] } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: PORTAL_PLAN_SELECT,
      },
      events: { where: { visibleToCreditor: true }, orderBy: { occurredAt: 'desc' }, take: STEPS, select: { title: true, occurredAt: true } },
    },
  });
  if (!ledger || !found) return null;
  const comments = commentIds.length
    ? await tx.caseComment.findMany({
        where: { id: { in: commentIds }, caseId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: { id: true, text: true, createdAt: true, invoice: { select: { number: true } } },
      })
    : [];
  return { ledger, found, comments };
}
type Facts = NonNullable<Awaited<ReturnType<typeof factsOf>>>;

/** What the file prints; `codes`: those of the debtor, taken out of the comments (they open the cases of every creditor). */
export function creditorFileView(
  { ledger, found, comments }: Facts & { ledger: Ledger },
  codes: readonly string[],
  firm: Firm,
  today: string,
): CreditorFileData {
  const [latest] = found.plans;
  const plan = latest ? portalPlan(latest, found.payments) : null;
  return {
    ...caseStatementView(ledger, { reference: found.reference, debtor: shownName(found), creditor: found.creditor.name }, firm, today),
    plan: plan && {
      state: PORTAL_PLAN_STATE_LABELS[plan.state],
      total: money(plan.total),
      method: plan.method === 'CHEQUE' ? 'chèque' : 'virement',
      installments: plan.installments.map((item) => ({
        number: `${item.number}/${plan.installments.length}`,
        dueOn: day(item.date),
        amount: money(item.amount),
        state: INSTALLMENTS[item.state],
      })),
    },
    steps: found.events.toReversed().map((event) => ({ on: day(dayOf(event.occurredAt)), title: event.title })),
    comments: comments.map((comment) => ({
      on: day(dayOf(comment.createdAt)),
      about: comment.invoice ? `Facture ${comment.invoice.number}` : 'Le débiteur',
      text: withoutCodes(comment.text, codes),
    })),
  };
}

/**
 * « Dossier remis au créancier » (question 485): written with the rights of whoever asked for it, read again now, then filed
 * in the case, clean and unshared. A chosen comment changed or deleted since, or a value of the firm between brackets:
 * nothing is written, and the screen says why.
 */
export const creditorFileJobs = (storage: Storage, pdf: Pick<PdfRenderer, 'render'>, templates: string, vault: Vault): Record<string, JobDefinition> => {
  const assets = charteAssets(templates);
  return {
    'creditor-file-pdf': {
      from: ['STAFF'],
      // Written once: the line is no longer pending afterwards.
      repeatable: true,
      run: async ({ payload, asAuthor, authorize }) => {
        const id = String(payload.file);
        const asked = await asAuthor((tx) =>
          tx.creditorFile.findUnique({ where: { id }, select: { caseId: true, creditorId: true, status: true, commentIds: true, commentsDigest: true } }),
        );
        if (!asked) throw new GiveUp('UNKNOWN_CREDITOR_FILE');
        if (asked.status !== 'PENDING') return;
        const asApplication = await authorize(mayActOn(asked.caseId));
        const failed = (failure: 'FIRM_INCOMPLETE' | 'CHANGED') =>
          asApplication((tx) => tx.creditorFile.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'FAILED', failure } }));
        const today = dayOf(new Date());
        const facts = await asAuthor((tx) => factsOf(tx, asked.caseId, asked.commentIds, today));
        if (!facts) throw new GiveUp('UNKNOWN_CASE');
        if (commentsDigest(facts.comments) !== asked.commentsDigest) return void (await failed('CHANGED'));
        const [settings, codes] = await asApplication(
          async (tx) =>
            [
              await SettingValues.read(tx),
              facts.comments.length ? await codesOfSender(tx, vault, { caseId: asked.caseId, kind: 'EMAIL', value: '' }) : [],
            ] as const,
        );
        const firm = {
          ...(Object.fromEntries(FIRM_FIELDS.map((field) => [field, settings.text('firm', 'cabinet', field)])) as Firm),
          email: settings.text('firm', 'cabinet', 'email'),
        };
        if (FIRM_FIELDS.some((field) => !firm[field].trim())) return void (await failed('FIRM_INCOMPLETE'));
        let bytes: Buffer;
        try {
          bytes = await pdf.render(renderPage(createElement(CreditorFile, { data: creditorFileView(facts, codes, firm, today), assets })));
        } catch (error) {
          if (!(error instanceof FirmIncomplete)) throw error;
          return void (await failed('FIRM_INCOMPLETE'));
        }
        const stored = await storage.put(bytes);
        try {
          await asApplication(async (tx) => {
            const { reference } = facts.found;
            const document = await tx.document.create({
              data: {
                caseId: asked.caseId,
                creditorId: asked.creditorId,
                category: 'EVIDENCE',
                kind: 'PDF',
                title: `Dossier pour le créancier ${reference}`,
                originalName: `dossier-creancier-${reference}.pdf`,
                storageKey: stored.key,
                sizeBytes: stored.size,
                sha256: stored.sha256,
                source: 'GENERATED',
                visibleToDebtor: false,
                scanStatus: 'CLEAN',
                scannedAt: new Date(),
              },
              select: { id: true },
            });
            const { count } = await tx.creditorFile.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'READY', documentId: document.id } });
            if (!count) throw new GiveUp('ALREADY_WRITTEN');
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
