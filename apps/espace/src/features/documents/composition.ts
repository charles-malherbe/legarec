import {
  batchTemplate,
  composeChannelOf,
  composedChannel,
  composedTemplate,
  formatCents,
  formatDate,
  LETTER_TEMPLATES,
  needsFirstLetter,
  REMINDER_GAP_DAYS,
  skippedText,
  type ComposeData,
  type ComposedChannel,
  type ComposedTemplate,
  type LetterRecipient,
  type SendingOutcome,
  type templatesData,
} from '@legarec/contracts';
import type { IconName } from '@legarec/ui';
import type { z } from 'zod';

/** One template of « Modèles de documents » the page can write. */
export interface Model {
  id: ComposedTemplate;
  /** Its address in Paramètres › Modèles de documents. */
  slug: string;
  name: string;
  /** « Courrier » or « LRAR », as its badge there; unknown while the list is read. */
  kind?: string;
  hint: string;
}
type Templates = z.infer<typeof templatesData>['items'];

export const MODEL_ICONS: Record<ComposedTemplate, IconName> = { FRIENDLY: 'mail', FIRM: 'alert', FORMAL_NOTICE: 'gavel', CLEARANCE: 'check-circle' };
/** Each way a letter leaves, with the line that tells it apart. */
export const CHANNEL_CHOICES: Record<ComposedChannel, { icon: IconName; hint: string }> = {
  EMAIL_PDF: { icon: 'mail', hint: 'Part tout de suite, le PDF en pièce jointe' },
  REGISTERED_LETTER: { icon: 'lrar', hint: 'Preuve d’envoi et de réception, ne s’annule plus' },
  LETTER: { icon: 'file', hint: 'Imprimé et posté le jour ouvré suivant' },
  DOWNLOAD: { icon: 'download', hint: 'Rien ne part : le PDF est seulement généré' },
};

/** The price of a letter, by the last word of MySendingBox (29/12/2026); null for what leaves free of charge. */
export const priceOf = (channel: ComposedChannel, postage: ComposeData['postage']) =>
  channel === 'LETTER' || channel === 'REGISTERED_LETTER' ? { paid: postage[channel] } : null;
/** « à partir de 7.02 € » beside a way of sending that is paid; never an amount made up. */
export const priceMark = (channel: ComposedChannel, postage: ComposeData['postage']) => {
  const price = priceOf(channel, postage);
  if (!price) return null;
  return price.paid ? `à partir de ${formatCents(price.paid.price, { decimals: 'always' })}` : 'payant';
};
/** The same for what is confirmed: how many letters, and of which day the price is. */
export const priceLine = (channel: ComposedChannel, postage: ComposeData['postage'], count: number) => {
  const price = priceOf(channel, postage);
  if (!price) return null;
  if (!price.paid) return 'Payant, prix MySendingBox non connu';
  return `À partir de ${formatCents(price.paid.price * count, { decimals: 'always' })}${count > 1 ? ` pour ${count} courriers` : ''} (MySendingBox, prix du ${formatDate(price.paid.on)})`;
};

/** « 12/11/2026, lettre recommandée »: the last sending to the debtor, by e-mail or by post. */
const LAST_CHANNELS = { EMAIL: 'e-mail', LETTER: 'courrier simple', REGISTERED_LETTER: 'lettre recommandée' } as const;
export const lastSendingText = ({ lastSending }: Pick<LetterRecipient, 'lastSending'>) =>
  lastSending ? `${formatDate(lastSending.on)}, ${LAST_CHANNELS[lastSending.channel]}` : 'Aucun';
/** A reminder waits a week after the last sending, whatever its channel (29/12/2026); the PDF alone is sent to nobody. */
export const heldText = (recipient: LetterRecipient, template: ComposedTemplate, channel: ComposedChannel): string | null => {
  const last = recipient.lastSending;
  if (!last?.freeOn || !isReminder(template) || channel === 'DOWNLOAD') return null;
  return `Dernier envoi le ${formatDate(last.on)} (${LAST_CHANNELS[last.channel]}), il y a moins de ${REMINDER_GAP_DAYS} jours : la prochaine relance peut partir le ${formatDate(last.freeOn)}.`;
};

/**
 * What the page offers: the letters of « Modèles de documents », by their name and in their order there, without those
 * hidden. A grouped sending takes the two first reminders alone, as the API. Those of the catalogue while the list is read.
 */
export function modelsOf(templates: Templates | undefined, batch: boolean): Model[] {
  const writes = (id: ComposedTemplate) => !batch || batchTemplate.options.some((one) => one === id);
  const known = composedTemplate.options.filter(writes);
  const model = (id: ComposedTemplate): Model => ({ id, slug: LETTER_TEMPLATES[id].slug, name: LETTER_TEMPLATES[id].label, hint: LETTER_TEMPLATES[id].hint });
  if (!templates) return known.map(model);
  return templates.flatMap((item) => {
    const id = item.hidden ? undefined : known.find((one) => LETTER_TEMPLATES[one].slug === item.id);
    return id ? [{ ...model(id), name: item.name, kind: item.channel }] : [];
  });
}

/**
 * The template chosen before anyone picks one, from where the case stands: the certificate once everything is paid, the
 * friendly reminder as long as no first letter left (question 83), the firm one after it. The formal notice is always
 * picked by someone.
 */
export function advisedModel(models: Model[], recipient: LetterRecipient | null): Model | undefined {
  const wanted: ComposedTemplate = recipient?.settled ? 'CLEARANCE' : recipient?.firstLetter ? 'FIRM' : 'FRIENDLY';
  return models.find((item) => item.id === wanted) ?? models[0];
}

/** A certificate is never registered: the API refuses it. */
export const channelsOf = (template: ComposedTemplate): ComposedChannel[] =>
  composedChannel.options.filter((id) => template !== 'CLEARANCE' || id !== 'REGISTERED_LETTER');

/** The first letter of a case is the friendly reminder, registered (question 83); else the channel of the template. */
export const advisedChannel = (template: ComposedTemplate, recipient: LetterRecipient | null): ComposedChannel =>
  template === 'FRIENDLY' && recipient && !recipient.firstLetter
    ? 'REGISTERED_LETTER'
    : composedChannel.catch('DOWNLOAD').parse(composeChannelOf(LETTER_TEMPLATES[template].channel));

export const isReminder = (template: ComposedTemplate) => template !== 'CLEARANCE';
/** What waits for the first letter of the case, whatever leaves by e-mail or plain letter included (question 83). */
export const lacksFirstLetter = (recipient: LetterRecipient, template: ComposedTemplate, channel: ComposedChannel) =>
  !recipient.firstLetter && needsFirstLetter(template, channel);

/** What a grouped sending left out, after what it did: « 2 non envoyés : … ». */
export const withSkipped = (outcome: SendingOutcome, done: string) => {
  const left = skippedText(outcome);
  return left ? `${done} ${left}.` : done;
};
