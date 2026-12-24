import {
  companyName,
  formatDate,
  formatCents,
  formatExact,
  fullName,
  LETTER_TEMPLATES,
  letterAmount,
  letterSchedule,
  letterTotals,
  type LetterRecipient,
  type LetterTemplate,
} from '@legarec/contracts';

export const recipientName = (recipient: Pick<LetterRecipient, 'name' | 'isIndividual'>) =>
  recipient.isIndividual ? fullName(recipient.name) : companyName(recipient.name);
/** « M. Julien Ferrand » → « M. Julien FERRAND »; « Service comptabilité » as written. */
export const contactName = (contact: string) => (/^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(contact.trim()) ? fullName(contact) : contact);

export interface LetterChoices {
  template: LetterTemplate;
  delay: number;
  months: number;
  indemnity: boolean;
  today: string;
}
/** What the letter says, as the preview of the web portal (ComposePage.tsx): the PDF itself is written by the server. */
export function letterText(recipient: LetterRecipient, { template, delay, months, indemnity, today }: LetterChoices) {
  const totals = letterTotals(recipient, indemnity);
  const creditor = companyName(recipient.creditor);
  const principal = formatCents(totals.principal);
  const fees = formatCents(totals.indemnity);
  const body: Record<LetterTemplate, (string | false)[]> = {
    FRIENDLY: [
      `Sauf erreur de notre part, nous n’avons pas reçu le règlement des factures ci-dessous, d’un montant total de ${principal}, dont le recouvrement amiable nous a été confié par notre client ${creditor}.`,
      `Il s’agit peut-être d’un simple oubli. Nous vous remercions de procéder au règlement sous ${delay} jours.`,
      'Si votre paiement a été effectué entre-temps, merci de ne pas tenir compte de ce courrier.',
    ],
    FIRM: [
      `Malgré notre précédent rappel du ${recipient.lastReminder ? formatDate(recipient.lastReminder) : '—'}, les factures ci-dessous restent impayées pour un montant de ${principal}.`,
      `Nous vous demandons de régler cette somme sous ${delay} jours. À défaut, notre client ${creditor} pourra nous autoriser à engager une procédure judiciaire.`,
      indemnity &&
        `Conformément à l’article L441-10 du Code de commerce, une indemnité forfaitaire pour frais de recouvrement de 40 € par facture est due, soit ${fees}.`,
    ],
    FORMAL_NOTICE: [
      `En vertu du mandat qui nous a été confié par ${creditor}, nous vous mettons en demeure de régler la somme de ${formatCents(totals.total)}, soit ${principal} en principal, ${formatCents(totals.interest)} d’intérêts${indemnity ? ` et ${fees} d’indemnités forfaitaires de recouvrement` : ''}.`,
      `À défaut de règlement dans un délai de ${delay} jours à compter de la réception de la présente, notre client se réserve le droit d’engager à votre encontre une procédure judiciaire, sans autre avis.`,
      'La présente vaut mise en demeure au sens de l’article 1344 du Code civil.',
    ],
    PAYMENT_PLAN: [
      `Suite à notre échange, et avec l’accord de notre client ${creditor}, nous vous proposons de régler la somme de ${principal} en ${months} mensualités selon le calendrier ci-dessous.`,
      'Pour le signer, cliquez sur « Signer l’échéancier » dans votre espace de paiement. Tout incident de paiement rendra le solde restant immédiatement exigible.',
    ],
    CLEARANCE: [
      `Nous attestons que ${recipientName(recipient)} a réglé l’intégralité des sommes dues à notre client ${creditor} au titre des factures ci-dessous, soit ${principal}.`,
      `Le dossier ${recipient.reference} est clos. Aucune autre somme n’est due à ce titre.`,
    ],
  };
  const { firstLetter } = recipient;
  const recalled =
    firstLetter && template !== 'FRIENDLY' && template !== 'CLEARANCE'
      ? `Référence de notre premier courrier : ${firstLetter.reference}, envoyé le ${formatDate(firstLetter.date)}.`
      : false;
  const lines =
    template === 'PAYMENT_PLAN'
      ? letterSchedule(totals.principal, months, today).map((item, index) => ({
          label: `Mensualité ${index + 1}/${months} · ${formatDate(item.date)}`,
          value: formatExact(item.amount),
        }))
      : recipient.invoices.map((item) => ({ label: `${item.number} · échue le ${formatDate(item.due)}`, value: formatExact(item.amount) }));
  return {
    subject: LETTER_TEMPLATES[template].subject,
    paragraphs: [...body[template], recalled].filter((text): text is string => typeof text === 'string'),
    lines,
    total: { label: template === 'CLEARANCE' ? 'Total réglé' : 'Total dû', value: formatExact(letterAmount(template, recipient, indemnity)) },
  };
}
