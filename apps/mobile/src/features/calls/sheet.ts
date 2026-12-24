import {
  CALL_OUTCOMES,
  companyName,
  daysLater,
  emailText,
  formatCents,
  formatDate,
  fullName,
  parseCents,
  RECAP_OUTCOMES,
  TCX_CODES,
  type CallDisputeReason,
  type CallOutcome,
  type CallQualification,
  type CallTarget,
} from '@legarec/contracts';
import type { Tone } from '../../ui/theme';

export const KIND: Record<CallTarget['kind'], { label: string; tone: Tone }> = {
  CALL: { label: 'Appel', tone: 'neutral' },
  CALLBACK: { label: 'Rappel', tone: 'warning' },
  MISSED: { label: 'Manqué', tone: 'danger' },
  PROMISE: { label: 'Promesse non tenue', tone: 'danger' },
  CAMPAIGN: { label: 'Campagne', tone: 'info' },
};
export const PRIORITY = { HIGH: 'Haute', MEDIUM: 'Moyenne', NORMAL: 'Normale' } as const;
export const RECALLS = [
  { value: '1h', label: 'Dans 1 h', text: 'dans 1 h' },
  { value: 'tomorrow', label: 'Demain 10:00', text: 'demain à 10:00' },
  { value: 'friday', label: 'Vendredi 9:00', text: 'vendredi à 9:00' },
  { value: 'custom', label: 'Autre date…', text: 'date à choisir dans l’agenda' },
] as const;
/** Why the sheet was not saved, besides the rules of a sending. */
export const SHEET_REFUSALS: Record<string, string> = {
  NO_CREDITOR_ACCOUNT: 'le créancier n’a plus aucun compte actif dans son espace',
  CHANGED: 'le nombre de comptes de l’espace créancier a changé',
  NO_MOBILE: 'le dossier n’a aucun numéro de mobile utilisable',
};
/** The number called first: the main one, unless it is known to be wrong. */
export const phoneOf = (target: CallTarget) => {
  const usable = target.coordinates.filter((item) => item.kind === 'PHONE' && item.status !== 'INVALID');
  return usable.find((item) => item.primary) ?? usable[0];
};
/** The address the recap goes to: the main usable one, as the confirmation shows it. */
export const recapAddress = (target: CallTarget) => {
  const usable = target.coordinates.filter((item) => item.kind === 'EMAIL' && item.status !== 'INVALID');
  return (usable.find((item) => item.primary) ?? usable[0])?.value ?? null;
};
/** An amount as its field shows it: « 18 600 » or « 1 250.50 ». */
export const typed = (cents: number) => formatCents(cents).replace(/\s?€$/u, '');

export interface Draft {
  who: 'main' | 'other' | 'desk' | 'none';
  otherName: string;
  outcome: CallOutcome | '';
  notes: string;
  promise: string;
  promiseDate: string;
  method: 'TRANSFER' | 'CHEQUE';
  invoices: string[];
  months: '3' | '6' | '8' | '12';
  recall: (typeof RECALLS)[number]['value'];
  reason: CallDisputeReason;
  suspend: boolean;
  askCreditor: boolean;
  paidOn: string;
  paymentReference: string;
  voicemail: boolean;
  smsLink: boolean;
  recap: boolean;
}
export function newDraft(target: CallTarget, today: string): Draft {
  const first = target.invoices[0];
  return {
    who: 'main',
    otherName: '',
    outcome: '',
    notes: target.note,
    promise: first ? typed(first.amount) : '',
    promiseDate: daysLater(today, 7),
    method: 'TRANSFER',
    invoices: first ? [first.number] : [],
    months: '6',
    recall: 'tomorrow',
    reason: 'Marchandise ou prestation non conforme',
    suspend: true,
    askCreditor: true,
    paidOn: today,
    paymentReference: '',
    voicemail: true,
    smsLink: false,
    recap: false,
  };
}
export const outcomeLabel = (outcome: CallOutcome | '') => CALL_OUTCOMES.find((item) => item.code === outcome)?.label ?? '';
/** Asked of the creditor only when somebody of its space can read it. */
export const asksCreditor = (draft: Draft, target: CallTarget) => draft.askCreditor && target.creditorAccounts > 0;

/** Everything that prevents the sheet from being saved, under the name of its field. */
export function problemsOf(draft: Draft): Partial<Record<'outcome' | 'promise' | 'invoices' | 'paymentReference', string>> {
  if (!draft.outcome) return { outcome: 'Choisissez le résultat de l’appel.' };
  if (draft.outcome === 'PROMISE_TO_PAY')
    return {
      ...((parseCents(draft.promise) ?? 0) > 0 ? {} : { promise: 'Indiquez le montant promis.' }),
      ...(draft.invoices.length > 0 ? {} : { invoices: 'Cochez au moins une facture concernée.' }),
    };
  if (draft.outcome === 'ALREADY_PAID' && !draft.paymentReference.trim()) return { paymentReference: 'Indiquez la référence.' };
  return {};
}
/** Why the recap cannot leave with this sheet; null when it may. */
export function recapBlocked(draft: Draft, target: CallTarget): string | null {
  if (!draft.outcome) return 'Choisissez d’abord le résultat de l’appel.';
  if (!RECAP_OUTCOMES.includes(draft.outcome)) return 'Pas de récapitulatif quand personne n’a répondu.';
  if (!recapAddress(target)) return 'Aucune adresse e-mail utilisable dans le dossier.';
  return draft.outcome === 'DISPUTE' && draft.suspend ? 'Les envois au débiteur sont suspendus par le litige.' : null;
}

/** The sheet as the API takes it, and what leaves with it: said in the confirmation. */
export function sheetOf(draft: Draft, target: CallTarget, outcome: CallOutcome): { sheet: CallQualification; sendings: string[] } {
  const asking = asksCreditor(draft, target);
  const accounts = target.creditorAccounts;
  const recapTo = draft.recap && !recapBlocked(draft, target) ? recapAddress(target) : null;
  const amount = parseCents(draft.promise);
  const sheet: CallQualification = {
    outcome,
    tcxCode: TCX_CODES[outcome],
    interlocutor: { main: target.contact, other: draft.otherName.trim() || 'autre interlocuteur', desk: 'standard', none: 'interlocuteur non identifié' }[
      draft.who
    ],
    notes: draft.notes,
    promise: outcome === 'PROMISE_TO_PAY' && amount ? { amount, date: draft.promiseDate, method: draft.method, invoices: draft.invoices } : null,
    alreadyPaid: outcome === 'ALREADY_PAID' ? { paidOn: draft.paidOn, reference: draft.paymentReference.trim() } : null,
    dispute: outcome === 'DISPUTE' ? { reason: draft.reason, suspendReminders: draft.suspend, askCreditor: asking, ...(asking ? { accounts } : {}) } : null,
    absent: outcome === 'ABSENT' ? { voicemail: draft.voicemail, smsLink: draft.smsLink } : null,
    months: outcome === 'PAYMENT_PLAN' ? Number(draft.months) : null,
    recall: outcome === 'CALLBACK' ? draft.recall : null,
    // A call placed from the phone is not recorded by the firm: nothing to announce, and no recording to look for.
    announced: false,
    sendRecap: recapTo !== null,
    ...(recapTo ? { recapRecipient: recapTo } : {}),
  };
  const many = accounts > 1 ? 's' : '';
  const sendings = [
    sheet.absent?.smsLink && 'SMS avec le lien de l’espace paiement',
    recapTo && `${outcome === 'PROMISE_TO_PAY' ? 'E-mail de confirmation de promesse' : 'Récapitulatif par e-mail'} à ${emailText(recapTo)}`,
    sheet.dispute?.askCreditor && `Demande d’avis dans l’espace créancier (${accounts} compte${many} actif${many}, averti${many} par e-mail)`,
  ].filter((item): item is string => typeof item === 'string');
  return { sheet, sendings };
}

/** What the saving does, and what is left to the colleague. */
export function nextAction(draft: Draft, target: CallTarget): string {
  const again = 'nouvel essai à planifier vous-même : « Planifier une relance » dans Relances.';
  const day = formatDate(draft.promiseDate).slice(0, 5);
  switch (draft.outcome) {
    case '':
      return 'choisissez un résultat pour afficher l’action suivante.';
    case 'PROMISE_TO_PAY':
      return `relances suspendues jusqu’au ${day} inclus · contrôle du paiement le ${day}, à faire vous-même · s’il n’est pas reçu, « Envoyer une relance » depuis la fiche du dossier dès le lendemain.`;
    case 'PAYMENT_PLAN':
      return `proposition de ${draft.months} mensualités à envoyer vous-même : « Proposer un échéancier » depuis la fiche du dossier.`;
    case 'CALLBACK':
      return draft.recall === 'custom'
        ? 'rappel à planifier vous-même : « Planifier une relance » dans Relances.'
        : `rappel ${RECALLS.find((item) => item.value === draft.recall)?.text}, ajouté à votre file d’appels et à l’agenda.`;
    case 'DISPUTE':
      return `${draft.suspend ? 'relances suspendues · ' : ''}avis de ${companyName(target.creditor)} ${asksCreditor(draft, target) ? 'demandé dans son espace, onglet « Demandes ».' : 'à demander vous-même : « Demander au créancier » depuis la fiche du dossier.'}`;
    case 'ALREADY_PAID':
      return 'paiement à vérifier et justificatif à demander vous-même, depuis la fiche du dossier.';
    case 'ABSENT':
      return `${draft.smsLink ? 'SMS avec le lien de l’espace paiement envoyé au mobile · ' : ''}${again}`;
    case 'NO_ANSWER':
      return again;
    case 'WRONG_NUMBER':
      return 'appeler un autre numéro du débiteur, ou en trouver un vous-même et l’ajouter depuis la fiche du dossier.';
  }
}
/** What to say, step by step. */
export const scriptOf = (target: CallTarget): [string, string][] => [
  ['Se présenter', `Au nom de Legarec, pour le compte de ${companyName(target.creditor)}. Vérifier que l’on parle à ${fullName(target.contact)}.`],
  ['Rappeler la créance', `${formatCents(target.amount)} restent dus, retard maximal de ${target.daysLate} j. Citer les numéros de facture si demandé.`],
  ['Vérifier les coordonnées', 'Confirmer le numéro et l’adresse e-mail.'],
  ['Obtenir un engagement', `Une date et un montant précis. Sinon, proposer un échéancier (${target.planMonths} mois maximum sans validation).`],
  ['Conclure', 'Reformuler l’engagement et annoncer l’e-mail de confirmation avec le lien de l’espace paiement.'],
];
