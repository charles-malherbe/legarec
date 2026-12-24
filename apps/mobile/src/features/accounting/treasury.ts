import {
  BANK_RULE_LABELS,
  type bankConnectionStatus,
  companyName,
  formatCents,
  PROPOSAL_REASON_LABELS,
  type bankData,
  type BankProposals,
  type BankStatus,
  type BankTransaction,
  type commissionData,
  type InvoiceProposal,
  type remittanceBatches,
  type RemittanceLine,
  type RemittanceRow,
  type RemittanceState,
} from '@legarec/contracts';
import type { z } from 'zod';
import { euros } from '../../lib/cases';
import { ApiError } from '../../lib/client';
import { counted } from '../../lib/groups';
import type { Figure } from '../../ui/kit';
import type { Tone } from '../../ui/theme';

export type Bank = z.infer<typeof bankData>;
export type Commissions = z.infer<typeof commissionData>;
export type Batch = z.infer<typeof remittanceBatches>['items'][number];
export type Credit = BankProposals['credits'][number];
export type Retained = { creditorId: string; reason: string }[];
export type Section = 'remittances' | 'bank' | 'commission';

export const REMITTANCE_TONES: Record<RemittanceState, Tone> = {
  READY: 'success',
  BELOW_MINIMUM: 'neutral',
  NO_ACCOUNT: 'danger',
  NO_MANDATE: 'danger',
  RETAINED: 'warning',
  PAID: 'marine',
};
export const isMade = (row: Pick<RemittanceRow, 'state'>) => row.state === 'READY' || row.state === 'PAID';
/** The rows of the batch to validate, those kept out of it marked with their reason. */
export const withRetained = (rows: RemittanceRow[], retained: Retained): RemittanceRow[] =>
  rows.map((row) => {
    const kept = retained.find((item) => item.creditorId === row.creditorId);
    return kept ? { ...row, state: 'RETAINED', reason: kept.reason } : row;
  });
const add = <T>(items: readonly T[], pick: (item: T) => number) => items.reduce((sum, item) => sum + pick(item), 0);
/** What the batch amounts to: the creditors that will be paid, then those put off. */
export function batchTotals(rows: RemittanceRow[]) {
  const ready = rows.filter((row) => row.state === 'READY');
  const deferred = rows.filter((row) => row.state === 'BELOW_MINIMUM');
  return {
    ready,
    blocked: rows.filter((row) => row.state === 'NO_ACCOUNT' || row.state === 'NO_MANDATE'),
    collected: add(ready, (row) => row.collected),
    fees: add(ready, (row) => row.feesGross),
    clawbacks: add(ready, (row) => row.clawbacks),
    toPay: add(ready, (row) => row.toPay),
    deferred: { count: deferred.length, amount: add(deferred, (row) => row.collected) },
  };
}
/** The day of a batch, as the portal of the creditor says it: paid, or else validated. */
export const dayOfBatch = (batch: Pick<Batch, 'paidOn' | 'validatedAt'>) => batch.paidOn ?? batch.validatedAt.slice(0, 10);
export const lineTotals = (lines: RemittanceLine[]) => ({
  count: lines.filter((line) => line.kind === 'PAYMENT').length,
  amount: add(lines, (line) => line.amount),
});

const amountsOf = <T>(items: readonly T[] | undefined, pick: (item: T) => number) => (items ? euros(add(items, pick)) : '—');
/** The four figures of the page: each says what is left to do. */
export function treasuryFigures(data: { rows?: RemittanceRow[]; bank?: Bank; commissions?: Commissions }): Figure[] {
  const ready = data.rows?.filter((row) => row.state === 'READY');
  // What recovery received on the account: neither a debit nor a credit put aside.
  // The examples of the demonstration are on the web portal: here, nothing was read yet.
  const bank = data.bank?.demo ? undefined : data.bank;
  const received = bank?.transactions.filter((item) => item.amount > 0 && item.status !== 'OUT_OF_SCOPE');
  const credits = received?.filter((item) => item.status === 'TO_MATCH');
  const matched = received?.filter((item) => item.status === 'MATCHED').length ?? 0;
  const drafts = data.commissions?.drafts;
  return [
    {
      label: 'À verser aux créanciers',
      value: amountsOf(ready, (row) => row.toPay),
      sub: ready?.length ? `${counted(ready.length, 'virement')} à valider` : 'Aucun lot à valider',
    },
    {
      label: 'Virements à associer',
      value: amountsOf(credits, (item) => item.amount),
      sub: credits?.length ? `${counted(credits.length, 'virement')} sur le compte dédié` : credits ? 'Tout est associé' : 'Aucun virement reçu',
      tone: credits?.length ? 'warning' : undefined,
    },
    {
      label: 'Virements rapprochés',
      value: received?.length ? `${Math.round((matched / received.length) * 100)} %` : '—',
      sub: received?.length ? `${matched} sur ${counted(received.length, 'reçu')}` : 'Aucun virement reçu',
    },
    {
      label: 'Commission à facturer',
      value: amountsOf(drafts, (item) => item.gross),
      sub: drafts?.length ? `TTC · ${counted(drafts.length, 'brouillon')} à vérifier` : 'Aucun brouillon à vérifier',
    },
  ];
}

export type BankState = 'PROPOSED' | BankStatus;
export const BANK_STATES = ['TO_MATCH', 'PENDING', 'MATCHED', 'OUT_OF_SCOPE'] as const satisfies readonly BankStatus[];
/** The credits with a proposal: dealt with in « Propositions », never shown twice. */
export const proposedCredits = (credits: Credit[] | undefined) => (credits ?? []).filter((credit) => credit.proposals.length > 0);
export const operationsOf = (transactions: BankTransaction[], status: BankStatus, proposed: Credit[]) =>
  transactions.filter((item) => item.status === status && !(status === 'TO_MATCH' && proposed.some((credit) => credit.id === item.id)));
/** What was paid against what is left of the invoices named. */
export const gapText = (gap: number) =>
  gap === 0 ? 'Égal au reste dû' : gap > 0 ? `${formatCents(gap)} de plus que le reste dû` : `${formatCents(-gap)} de moins que le reste dû`;
export const whyText = (proposal: Pick<InvoiceProposal, 'sure' | 'rule' | 'reason'>) =>
  proposal.sure ? BANK_RULE_LABELS[proposal.rule] : PROPOSAL_REASON_LABELS[proposal.reason];
const FAILURES: Record<string, string> = {
  CHANGED: 'Le dossier ou son virement a changé entre-temps : associez de nouveau.',
  NOT_ALLOWED: 'Le droit d’agir sur ce dossier a été perdu : associez de nouveau.',
};
export const failureOf = (code: string) => FAILURES[code] ?? 'L’association n’a pas pu être appliquée : associez de nouveau.';
const hour = (at: string) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
/** Who associated an operation, and when it is applied. */
export function matchText({ status, match }: Pick<BankTransaction, 'status' | 'match'>): string {
  if (!match) return '';
  const auto = match.kind === 'AUTO';
  if (status !== 'PENDING') return auto ? 'Rapproché automatiquement' : `Rapproché par ${match.decidedBy ?? '—'}`;
  const by = auto ? 'Associé par l’application' : `Associé par ${match.decidedBy ?? '—'}`;
  return `${by}, appliqué ${match.applyAfter ? `vers ${hour(match.applyAfter)}` : 'bientôt'}`;
}
export const CONNECTION_TONES: Record<z.infer<typeof bankConnectionStatus>, Tone> = {
  ACTIVE: 'success',
  PENDING: 'info',
  REVOKED: 'neutral',
  EXPIRED: 'danger',
  FAILED: 'danger',
};
export const EXPORT_MAX_DAYS = 400;
export function exportProblem(from: string, to: string): string | undefined {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return days < 0 ? 'La fin précède le début.' : days > EXPORT_MAX_DAYS ? `${EXPORT_MAX_DAYS} jours au plus.` : undefined;
}
export const rateText = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`;
export const commissionRefusal = (error: unknown): string | null =>
  !(error instanceof ApiError) || error.status !== 409
    ? null
    : error.code === 'FIRM_INCOMPLETE'
      ? 'L’identité du cabinet est incomplète (Paramètres › Cabinet) : aucune facture n’est émise.'
      : 'Le brouillon a changé depuis son affichage (un chèque impayé, un nouveau paiement) : vérifiez-le de nouveau.';
export const debtorOf = (debtor: string | null) => (debtor ? companyName(debtor) : 'Débiteur anonymisé');
