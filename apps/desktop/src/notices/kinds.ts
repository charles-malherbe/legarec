import type { IconName, Tone } from '@legarec/ui';
import type { NoticeKind, NoticeWay } from '../native/bridge';

/** The subject of a notification: its name in the settings, its picture and its colour (scripts/icones-avis.mjs). */
export const NOTICE_KINDS: Record<NoticeKind, { label: string; detail: string; icon: IconName; tone: Tone }> = {
  PAYMENT: { label: 'Paiements', detail: 'Virement rapproché, chèque encaissé', icon: 'euro', tone: 'success' },
  MESSAGE: { label: 'Réponses des débiteurs', detail: 'E-mail, SMS ou espace paiement', icon: 'sms', tone: 'violet' },
  DEADLINE: { label: 'Échéances', detail: 'Promesse non tenue, délai judiciaire', icon: 'clock', tone: 'danger' },
  CREDITOR: { label: 'Créanciers', detail: 'Accord, refus, nouvelles créances', icon: 'building', tone: 'marine' },
  EMAIL: { label: 'Messagerie du cabinet', detail: 'Nouveaux e-mails, sans leur expéditeur', icon: 'mail', tone: 'info' },
  OWN_EMAIL: { label: 'Mes messageries', detail: 'Vos propres boîtes, sans l’expéditeur', icon: 'mail', tone: 'neutral' },
  CALL: { label: 'Appels sans réponse', detail: 'Un appel reçu que personne n’a ouvert', icon: 'phone', tone: 'teal' },
  SYSTEM: { label: 'Legarec', detail: 'Envois en échec, mentions, imports', icon: 'bell', tone: 'marine' },
};
export const NOTICE_WAYS: { value: NoticeWay; label: string }[] = [
  { value: 'banner', label: 'Bandeau' },
  { value: 'centre', label: 'Sans bandeau' },
  { value: 'off', label: 'Cloche seulement' },
];

const HOUR = 3600;
/** « Ne pas déranger », from now: an hour, tomorrow at 8:00, or until it is turned off. */
export function quietChoices(now = new Date()): { label: string; until: number | null }[] {
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);
  const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
  return [
    { label: '1 heure', until: seconds(now) + HOUR },
    { label: 'Jusqu’à demain 8:00', until: seconds(tomorrow) },
    { label: 'Sans limite', until: null },
  ];
}
const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' });
/** « jusqu’à 14:30 », « jusqu’à dimanche 08:00 »; until it is turned off, nothing more to say. */
export function quietText(until: number | null, now = new Date()): string {
  if (until === null) return 'Ne pas déranger';
  const end = new Date(until * 1000);
  return `Ne pas déranger jusqu’à ${end.toDateString() === now.toDateString() ? '' : `${day.format(end)} `}${time.format(end)}`;
}
