import {
  billingTotals,
  companyName,
  creditedVat,
  daysLater,
  formatCents,
  formatDate,
  fullName,
  parseCents,
  type BillingData,
  type BillingDraft,
  type BillingLine,
  type BillingPeriod,
  type BillingStatistics,
  type BillingType,
  type CorrectableInvoice,
  type CreditNoteDraft,
  type CreditNoteFollowUp,
  type CreditNoteRow,
  type CreditNoteScope,
  type CreditNotesData,
} from '@legarec/contracts';
import { euros } from '../../lib/cases';
import { ApiError } from '../../lib/client';
import { counted } from '../../lib/groups';
import type { Figure } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { TYPES } from './templates';

/** An amount in a detail or a confirmation: always with its cents. */
export const money = (value: number) => formatCents(value, { decimals: 'always' });
/** The same, as a field shows it: without the sign. */
export const typedMoney = (cents: number) => money(cents).replace(/\s?€$/u, '');

export type Kind = BillingType | 'CREDIT_NOTE';
export const KINDS: { value: Kind; label: string }[] = [
  { value: 'INVOICE', label: 'Factures' },
  { value: 'QUOTE', label: 'Devis' },
  { value: 'CONTRACT', label: 'Contrats' },
  { value: 'CREDIT_NOTE', label: 'Avoirs' },
];
export const isKind = (value: unknown): value is Kind => KINDS.some((item) => item.value === value);
export const PERIODS: { value: BillingPeriod; label: string }[] = [
  { value: 'month', label: 'Mois' },
  { value: 'quarter', label: 'Trimestre' },
  { value: 'year', label: 'Année' },
];

/** The invoices a figure counts, shown alone in the list. */
export type Focus = 'issued' | 'settled' | 'due' | 'late';
type Dated = { date: string; settledOn?: string | null; dueOn?: string | null; left?: number };
/** Whether an invoice of the list is one of those the figure counts: as `app.billing_statistics` does. */
export function inFocus(invoice: Dated, focus: Focus, { from, to }: Pick<BillingStatistics, 'from' | 'to'>, today: string) {
  const during = (day: string) => day >= from && day <= to;
  if (focus === 'issued') return during(invoice.date);
  if (focus === 'settled') return !!invoice.settledOn && during(invoice.settledOn);
  const due = !invoice.settledOn && (invoice.left ?? 0) > 0;
  return focus === 'due' ? due : due && !!invoice.dueOn && invoice.dueOn < today;
}
export const focusOptions = ({ inLabel }: Pick<BillingStatistics, 'inLabel'>): { value: Focus | 'all'; label: string }[] => [
  { value: 'all', label: 'Toutes les factures' },
  { value: 'issued', label: `Factures émises ${inLabel}` },
  { value: 'settled', label: `Factures réglées ${inLabel}` },
  { value: 'due', label: 'Factures à encaisser' },
  { value: 'late', label: 'Factures en retard' },
];
/** « +12 % par rapport à 48 200 € (novembre 2026) »; nothing when there is nothing to compare with. */
function evolution(now: number, before: number, label: string): Figure['trend'] {
  if (before <= 0) return undefined;
  const percent = Math.round(((now - before) / before) * 100);
  const change = percent === 0 ? 'Stable' : `${percent > 0 ? '+' : '−'}${Math.abs(percent)} %`;
  return { text: `${change} par rapport à ${euros(before)} (${label})`, tone: percent === 0 ? 'neutral' : percent > 0 ? 'success' : 'danger' };
}
const invoices = (count: number, after = '') => `${counted(count, 'facture')}${after}`;
export const invoiceFigures = (data: BillingStatistics): Figure[] => [
  {
    label: `Facturé ${data.inLabel}`,
    value: `${euros(data.invoiced.net)} HT`,
    sub: `${invoices(data.invoiced.count)}, avoirs déduits`,
    trend: evolution(data.invoiced.net, data.invoiced.previous, data.previousLabel),
  },
  {
    label: `Encaissé ${data.inLabel}`,
    value: `${euros(data.collected.amount)} TTC`,
    sub: data.collected.count > 1 ? `${invoices(data.collected.count)} réglées` : `${invoices(data.collected.count)} réglée`,
    trend: evolution(data.collected.amount, data.collected.previous, data.previousLabel),
  },
  {
    label: 'À encaisser',
    value: `${euros(data.due.amount)} TTC`,
    sub: `${invoices(data.due.count)} non réglée${data.due.count > 1 ? 's' : ''} à ce jour`,
    tone: data.due.count > 0 ? 'warning' : undefined,
  },
  {
    label: 'En retard',
    value: `${euros(data.late.amount)} TTC`,
    sub: data.late.count > 0 ? `${invoices(data.late.count)}, échéance dépassée` : 'aucune échéance dépassée',
    tone: data.late.count > 0 ? 'danger' : undefined,
  },
];

export type BillingDocument = BillingData['documents'][number];
/** A line of the list, whatever it is: a document issued, a credit note, or a draft, which is its author's alone. */
export interface BillingRow {
  id: string;
  kind: Kind;
  number: string;
  client: string;
  idLine: string;
  subject: string;
  date: string;
  amount: string;
  status: string;
  tone: Tone;
  document?: BillingDocument;
  draft?: BillingDraft;
  creditDraft?: CreditNoteDraft;
}
/** « brouillon de facture », « de devis », « de contrat ». */
export const draftOf = (type: BillingType) => `de ${TYPES[type].label.toLowerCase()}`;
/** The drafts first, then the documents, as the web portal lists them. */
export const documentRows = (data?: Pick<BillingData, 'documents' | 'drafts'>): BillingRow[] => [
  ...(data?.drafts ?? []).map((draft) => {
    const kind = draft.type ?? 'INVOICE';
    return {
      id: draft.id,
      kind,
      number: 'Brouillon',
      client: draft.client,
      idLine: 'sans numéro, visible de vous seul',
      subject: TYPES[kind].templates.find((item) => item.id === draft.templateId)?.label ?? '',
      date: draft.updatedAt.slice(0, 10),
      amount: draft.amount === null ? '—' : euros(draft.amount),
      status: 'Brouillon',
      tone: 'neutral' as const,
      draft,
    };
  }),
  ...(data?.documents ?? []).map((document) => ({
    ...document,
    kind: document.type,
    amount: document.amount === null ? (document.duration ?? '—') : euros(document.amount),
    document,
  })),
];
/** What became of the amount of a credit note. */
export function creditNoteStatus(item: Pick<CreditNoteRow, 'followUp' | 'remittedOn'>): { status: string; tone: Tone } {
  if (item.followUp === 'DEDUCTED') return { status: 'Déduit de la facture', tone: 'success' };
  if (item.followUp === 'TRANSFER') return { status: 'Remboursement par virement', tone: 'neutral' };
  return item.remittedOn
    ? { status: `Au reversement du ${formatDate(item.remittedOn).slice(0, 5)}`, tone: 'marine' }
    : { status: 'Au prochain reversement', tone: 'warning' };
}
export const creditNoteRows = (data?: Pick<CreditNotesData, 'drafts' | 'items'>): BillingRow[] => [
  ...(data?.drafts ?? []).map((draft) => ({
    id: draft.id,
    kind: 'CREDIT_NOTE' as const,
    number: 'Brouillon',
    client: draft.client,
    idLine: 'sans numéro, visible de vous seul',
    subject: `Avoir sur ${draft.invoice}`,
    date: draft.updatedAt.slice(0, 10),
    amount: '—',
    status: 'Brouillon',
    tone: 'neutral' as const,
    creditDraft: draft,
  })),
  ...(data?.items ?? []).map((item) => ({
    id: item.id,
    kind: 'CREDIT_NOTE' as const,
    number: item.number,
    client: item.client.name,
    idLine: item.client.siren ? `SIREN ${item.client.siren}` : '',
    subject: `Avoir sur ${item.invoice}, statut : ${item.invoiceStatus === 'CANCELLED' ? 'Annulée par avoir' : 'Avoir partiel'}`,
    date: item.issuedOn,
    amount: euros(item.gross),
    ...creditNoteStatus(item),
  })),
];

/** The answer noted by hand: once, without any electronic signature. */
export type Answer = 'ACCEPTED' | 'REFUSED' | 'SIGNED';
export const ANSWERS: Record<Answer, { label: string; day: string; status: string }> = {
  ACCEPTED: { label: 'Marquer accepté', day: 'Accepté le', status: 'Accepté' },
  REFUSED: { label: 'Marquer refusé', day: 'Refusé le', status: 'Refusé' },
  SIGNED: { label: 'Marquer signé', day: 'Date de la seconde signature', status: 'Signé' },
};
export function answersTo({ decidable, type, status }: Pick<BillingDocument, 'decidable' | 'type' | 'status'>): Answer[] {
  if (!decidable) return [];
  if (type === 'CONTRACT') return ['SIGNED'];
  return status === 'Expiré' ? ['REFUSED'] : ['ACCEPTED', 'REFUSED'];
}
export function answerDayProblem(row: Pick<BillingDocument, 'type' | 'date' | 'validUntil'>, answer: Answer, day: string, today: string): string | undefined {
  if (day > today) return 'La date ne peut pas être après aujourd’hui.';
  if (day < row.date) return `La date ne peut pas précéder ${row.type === 'CONTRACT' ? 'le contrat' : 'le devis'}.`;
  if (answer === 'ACCEPTED' && row.validUntil && day > row.validUntil) return `Le devis n’était plus valable après le ${formatDate(row.validUntil)}.`;
  return undefined;
}
export const settlementProblem = (issuedOn: string, paidOn: string, today: string) =>
  paidOn > today ? 'Le règlement ne peut pas être daté après aujourd’hui.' : paidOn < issuedOn ? 'Le règlement ne peut pas précéder la facture.' : undefined;

/** A field of the firm left empty, as Paramètres › Cabinet names it. */
const FIRM_LABELS: Record<string, string> = {
  name: 'Nom du cabinet',
  address: 'Adresse',
  phone: 'Téléphone',
  siren: 'SIREN',
  vat: 'N° TVA',
  rcs: 'Capital et RCS',
};
export const firmGaps = (missing: string[]) => missing.map((item) => FIRM_LABELS[item] ?? item).join(', ');
export const missingOf = (error: unknown) => (error instanceof ApiError ? ((error.body as { missing?: string[] } | null)?.missing ?? []) : []);
const NAMED: Record<BillingType, { the: string; none: string }> = {
  INVOICE: { the: 'La facture a changé', none: 'Aucune facture n’a été émise' },
  QUOTE: { the: 'Le devis a changé', none: 'Aucun devis n’a été émis' },
  CONTRACT: { the: 'Le contrat a changé', none: 'Aucun contrat n’a été émis' },
};
/** What a refusal of the API says, once nothing was numbered; null for any other failure. */
export function billingRefusal(error: unknown, type: BillingType = 'INVOICE'): string | null {
  switch (error instanceof ApiError ? error.code : undefined) {
    case 'COMMISSION_BY_REMITTANCE':
      return 'La facture de commission est émise par le reversement : aucune facture n’a été créée.';
    case 'FIRM_INCOMPLETE':
      return `Identité du cabinet incomplète (${firmGaps(missingOf(error))}) : à saisir dans Paramètres › Cabinet. ${NAMED[type].none}.`;
    case 'CHANGED':
      return type === 'INVOICE'
        ? 'La facture a changé depuis l’affichage : rien n’a été fait. Vérifiez-la, puis recommencez.'
        : `${NAMED[type].the} depuis l’affichage, ou sa réponse est déjà notée : rien n’a été fait. Vérifiez-le, puis recommencez.`;
    case 'NOT_FOUND':
      return 'Ce brouillon ou ce client n’existe plus : rien n’a été fait.';
    case 'INVALID':
      return type === 'CONTRACT'
        ? 'Une condition du contrat est incomplète ou mal saisie (date d’effet, durée, préavis, taux, frais) : rien n’a été fait.'
        : 'Une valeur est incomplète ou mal saisie : rien n’a été fait.';
    default:
      return null;
  }
}

/** The lines typed, in cents, and what they add up to. */
export function readLines(lines: BillingLine[]) {
  const read = lines.map((line) => ({ label: line.label, quantity: Number(line.quantity.replace(',', '.')) || 0, unitPrice: parseCents(line.unitPrice) ?? 0 }));
  return { lines: read, totals: billingTotals(read) };
}
/** « Claire Besson, directrice financière » → « Claire BESSON, directrice financière »; « Signataire à compléter » as written. */
export const signerText = (signer: string) => {
  const [name = '', ...rest] = signer.split(', ');
  return [/^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(name.trim()) ? fullName(name) : name, ...rest].join(', ');
};
export const dueIn30Days = (today: string) => daysLater(today, 30);

/** The line of an invoice that bills the commission: « Honoraires de recouvrement » for a remittance, the first otherwise. */
export const commissionLine = <T extends { label: string }>(lines: readonly T[]) =>
  lines.find((line) => line.label.startsWith('Honoraires de recouvrement')) ?? lines.find((line) => line.label.startsWith('Commission')) ?? lines[0];
/** What a credit note takes off each line of its invoice, with its tax; the whole of what is left for a total one. */
export function creditedLines(invoice: Pick<CorrectableInvoice, 'lines'>, scope: CreditNoteScope, amounts: Record<string, string>) {
  const lines = invoice.lines.map((line) => {
    const text = scope === 'TOTAL' ? typedMoney(line.leftNet) : (amounts[line.id] ?? typedMoney(0));
    const net = scope === 'TOTAL' ? line.leftNet : parseCents(text || '0');
    const problem =
      net === null || net < 0
        ? 'Saisissez un montant en euros, par exemple 208.80.'
        : net > line.leftNet
          ? `Au plus ${money(line.leftNet)} HT : ce qui reste facturé sur cette ligne.`
          : undefined;
    const credited = problem ? 0 : (net ?? 0);
    return { line, text, net: credited, vat: creditedVat(line, credited), problem };
  });
  const net = lines.reduce((sum, item) => sum + item.net, 0);
  const vat = lines.reduce((sum, item) => sum + item.vat, 0);
  return { lines, net, vat, gross: net + vat, wrong: lines.some((item) => item.problem) };
}
export const sequelOf = (followUp: CreditNoteFollowUp, nextRemittance: string | null) =>
  followUp === 'DEDUCTED'
    ? 'Déduit de la facture'
    : followUp === 'TRANSFER'
      ? 'Remboursé par virement, à la main'
      : nextRemittance
        ? `Ajouté au reversement du ${formatDate(nextRemittance)}`
        : 'Ajouté au prochain reversement';
export const invoiceText = (item: CorrectableInvoice) => `${item.number} · ${companyName(item.client.name, item.client.legalName)} · ${money(item.left)} TTC`;
