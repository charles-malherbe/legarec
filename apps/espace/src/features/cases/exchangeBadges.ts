import type { Exchange } from '@legarec/contracts';
import type { Tone } from '@legarec/ui';

/** The badge of each kind of exchange: also those of « Échanges » in Débiteurs (10/12/2026). */
export const CHANNEL: Record<Exchange['channel'], { label: string; tone: Tone }> = {
  EMAIL_IN: { label: 'E-mail reçu', tone: 'info' },
  EMAIL_OUT: { label: 'E-mail envoyé', tone: 'marine' },
  CALL: { label: 'Appel', tone: 'success' },
  SMS_IN: { label: 'SMS reçu', tone: 'info' },
  SMS_OUT: { label: 'SMS envoyé', tone: 'marine' },
  LETTER: { label: 'Courrier', tone: 'neutral' },
  REGISTERED_LETTER: { label: 'LRAR', tone: 'neutral' },
  PORTAL_IN: { label: 'Espace débiteur', tone: 'teal' },
  PORTAL_OUT: { label: 'Réponse · espace débiteur', tone: 'marine' },
};
export const THREAD_PAGES = { EMAIL: '/e-mails', SMS: '/sms' } as const;
export const DELIVERY: Record<NonNullable<Exchange['delivery']>, Tone> = {
  QUEUED: 'neutral',
  SENT: 'neutral',
  UNCERTAIN: 'warning',
  DELIVERED: 'info',
  UNDELIVERED: 'danger',
  COMPLAINED: 'danger',
  ACKNOWLEDGED: 'success',
  FAILED: 'danger',
};
