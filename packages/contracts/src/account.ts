import { z } from 'zod';
import { newPassword, PASSWORD_MAX } from './auth';
import { phoneE164 } from './communication';
import { atMost, ID_MAX, NUMBER_MAX } from './limits';

export const accountSession = z.object({ id: z.string(), device: z.string(), meta: z.string(), mobile: z.boolean(), current: z.boolean() });
export type AccountSession = z.infer<typeof accountSession>;
/** Events a collaborator may be told of, with what is on at first. All of them concern cases: none for the Developer. */
export const NOTIFICATION_KINDS = [
  { id: 'payment', label: 'Paiement reçu', detail: 'Virement rapproché ou chèque encaissé', inApp: true, email: true },
  { id: 'promise', label: 'Promesse non tenue', detail: 'Le jour suivant la date promise', inApp: true, email: true },
  { id: 'message', label: 'Réponse d’un débiteur', detail: 'E-mail, SMS ou message de l’espace paiement', inApp: true, email: false },
  { id: 'deadline', label: 'Délai judiciaire proche', detail: '10 jours, 3 jours et la veille', inApp: true, email: true },
  { id: 'creditor', label: 'Décision d’un créancier', detail: 'Accord ou refus d’échéancier, de contentieux', inApp: true, email: true },
  { id: 'failure', label: 'Échec d’envoi', detail: 'E-mail rejeté, SMS non distribué', inApp: true, email: false },
  { id: 'import', label: 'Import de factures terminé', detail: 'Nouvelles créances confiées', inApp: true, email: false },
  { id: 'mention', label: 'Mention par un collègue', detail: 'Dans une note de dossier', inApp: true, email: true },
] as const;
export const notificationPreference = z.object({ id: z.string(), label: z.string(), detail: z.string(), inApp: z.boolean(), email: z.boolean() });
export const accountData = z.object({
  /** Read by the Android application; the site draws `mailSignature`. */
  signature: z.array(z.string()),
  absence: z.object({ substituteId: z.string(), from: z.string(), to: z.string(), autoReply: z.boolean() }),
  substitutes: z.array(z.object({ id: z.string(), name: z.string() })),
  passwordChangedOn: z.string(),
  twoFactor: z.object({ enabled: z.boolean(), method: z.enum(['TOTP', 'WEBAUTHN']).nullable(), mandatory: z.boolean(), since: z.string().nullable() }),
  sessions: z.array(accountSession),
  notifications: z.array(notificationPreference),
  dailySummary: z.boolean(),
  quietHours: z.boolean(),
  /** « 06 12 34 56 78 », or empty (11/12/2026). */
  personalMobile: z.string().optional(),
  /** Code of the lock screen (12/12/2026): chosen or not, and since when. */
  unlockCode: z.object({ set: z.boolean(), since: z.string().nullable() }),
});
export type AccountData = z.infer<typeof accountData>;
/** What the signature of one's e-mails says (26/12/2026), to be copied into another mail program: as the messages of Legarec carry it. */
export const mailSignature = z.object({
  name: z.string(),
  role: z.string(),
  address: z.string(),
  extension: z.string().nullable(),
  phone: z.string(),
  phoneHref: z.string(),
  firmAddress: z.string(),
});
export type MailSignature = z.infer<typeof mailSignature>;
export const profileForm = z.object({
  /**
   * The personal mobile of the collaborator (11/12/2026), empty to remove it. Their name is not theirs to change. Seen by them, the
   * Directors and the Responsable du recouvrement only.
   */
  personalMobile: z
    .string()
    .trim()
    .max(NUMBER_MAX, atMost(NUMBER_MAX))
    .refine((value) => value === '' || phoneE164(value) !== null, { error: 'Ce numéro de mobile n’est pas valide.' }),
});
/** The address Firebase gives to the application of one phone (24/12/2026): opaque, sent by the phone application alone. */
export const pushDeviceForm = z.object({ token: z.string().regex(/^[\w:.-]{20,4096}$/u, { error: 'Adresse du téléphone illisible.' }) });
const day = z.union([z.literal(''), z.iso.date()]);
export const absenceForm = z
  .object({ substituteId: z.string().max(ID_MAX), from: day, to: day, autoReply: z.boolean() })
  .refine((value) => !value.from || !value.to || value.from <= value.to, { path: ['to'], error: 'La fin doit suivre le début.' });
export const passwordForm = z.object({
  current: z.string().min(1, { error: 'Saisissez votre mot de passe actuel.' }).max(PASSWORD_MAX, atMost(PASSWORD_MAX)),
  next: newPassword.regex(/\d/u, { error: 'Ajoutez au moins un chiffre.' }).regex(/[^\p{L}\d\s]/u, { error: 'Ajoutez au moins un caractère spécial.' }),
});
export const totpSetup = z.object({ uri: z.string(), key: z.string() });
export type TotpSetup = z.infer<typeof totpSetup>;
/** Opaque WebAuthn creation options, passed as is to the browser. */
export const webauthnOptions = z.looseObject({ challenge: z.string() });
/** The delegations of the Director, by the person who may hold them (04/12/2026): the name, or « aucun titulaire ». */
/** The manager's delegation alone: the Developer has the rights of the Director by his role (19/12/2026). */
export const delegationsData = z.object({
  manager: z.object({ name: z.string(), administrative: z.boolean() }),
});
export const supportTicket = z.object({
  subject: z.string().max(200, atMost(200)),
  message: z.string().trim().min(10, { error: 'Décrivez votre question en quelques mots.' }).max(5000, atMost(5000)),
});
export const ticketSent = z.object({ number: z.string() });
