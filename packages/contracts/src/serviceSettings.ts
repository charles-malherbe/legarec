/**
 * The settings of the services, typed in Paramètres techniques since 07/12/2026: they were variables of the files of the
 * server. Each keeps the name of its former variable, by which the API reads it, and says where it is stored now. A value
 * that is absent, or that does not fit, is the safe one: everything simulated or in test, the AI off, no bucket.
 */
export const SERVICE_SETTINGS = {
  RESEND_ENV: 'technical.emails.mode',
  OVH_ENV: 'technical.emails.ovh-mode',
  MYSENDINGBOX_ENV: 'technical.courriers.mode',
  SMSPARTNER_ENV: 'technical.smspartner.mode',
  // Never a variable of the server: 3CX was real in production as soon as its keys were typed. Asked by the user on
  // 11/12/2026, a mode like the others; « Simulé » until it is changed.
  TCX_ENV: 'technical.telephonie.mode',
  // Hunter.io, the e-mail addresses of the debtors checked (request of the user, 13/12/2026): never variables of the server.
  // « Simulée » until it is changed; 100 verifications a month; the new addresses checked.
  HUNTER_ENV: 'technical.verification.mode',
  EMAIL_CHECKS_MONTHLY: 'technical.verification.monthly',
  EMAIL_CHECKS_NEW: 'technical.verification.new',
  API_PUBLIC_URL: 'technical.secrets.url',
  AI_ENABLED: 'technical.assistant.enabled',
  AI_PROVIDER: 'technical.assistant.provider',
  AI_BASE_URL: 'technical.assistant.base-url',
  IA_MODELE_RAPIDE: 'technical.assistant.fast',
  IA_MODELE_AVANCE: 'technical.assistant.advanced',
  AI_PRICE_INPUT: 'technical.assistant.price-input',
  AI_PRICE_OUTPUT: 'technical.assistant.price-output',
  AI_TRANSCRIPTION_MODEL: 'technical.assistant.transcription-model',
  AI_PRICE_TRANSCRIPTION: 'technical.assistant.price-transcription',
  S3_DOCUMENTS_BUCKET: 'technical.stockage.bucket',
  S3_REGION: 'technical.stockage.region',
  // The SFTP server of the firm where 3CX archives the recordings and their transcriptions (12/12/2026, instead of the
  // bucket `legarec-appels`): Legarec reads a recording there to play it, with its account `legarec-lecture`, never more.
  RECORDINGS_SFTP_HOST: 'technical.telephonie.archive-host',
  RECORDINGS_SFTP_PORT: 'technical.telephonie.archive-port',
  RECORDINGS_SFTP_USER: 'technical.telephonie.archive-user',
  RECORDINGS_SFTP_FOLDER: 'technical.telephonie.archive-folder',
  RECORDINGS_SFTP_FINGERPRINT: 'technical.telephonie.archive-fingerprint',
} as const;
export type ServiceSettingName = keyof typeof SERVICE_SETTINGS;

/** The choices of a mode: the safe one first, which is the value until it is changed. */
export const SERVICE_MODE_OPTIONS = { test: ['Test', 'Production'], simulated: ['Simulé', 'Production'], checks: ['Simulée', 'Production'] };
/** « Vérifications par mois » until the firm changes it: what the free plan of Hunter.io allows (50 credits, 0.5 each). */
export const EMAIL_CHECKS_MONTHLY_DEFAULT = 100;
/** The most « Vérifications par mois » accepts: a typing error never opens the budget wide. */
export const EMAIL_CHECKS_MONTHLY_MAX = 100_000;
/** The provider of the AI, as the screen says it, and as the API knows it. */
export const AI_PROVIDERS = { 'Compatible OpenAI': 'openai-compatible', Anthropic: 'anthropic', 'Simulé (hors production)': 'simulated' } as const;

/**
 * The modes that engage (`section.field` of Paramètres techniques): a `Confirm` with its summary before they are
 * recorded, a proof of identity before one is put in production, a line of the audit either way.
 */
export const SERVICE_MODES: Record<string, { label: string; on: string; off: string; body: string }> = {
  'emails.mode': {
    label: 'E-mails automatiques',
    on: 'Passer les e-mails automatiques en production ?',
    off: 'Repasser les e-mails automatiques en test ?',
    body: 'Les relances, quittances et e-mails des comptes partiront réellement par Resend vers les débiteurs et les créanciers.',
  },
  'emails.ovh-mode': {
    label: 'Boîtes OVH',
    on: 'Passer les boîtes OVH en production ?',
    off: 'Repasser les boîtes OVH en simulé ?',
    body: 'Les boîtes de legarec.fr seront lues, créées et modifiées chez OVH, et les e-mails des collaborateurs partiront de leur boîte.',
  },
  'courriers.mode': {
    label: 'Courriers MySendingBox (serveur)',
    on: 'Passer le serveur des courriers en production ?',
    off: 'Repasser le serveur des courriers en test ?',
    body: 'Les lettres et les LRAR seront postées et facturées par MySendingBox dès que le Directeur choisit aussi « Production » dans Paramètres › Cabinet.',
  },
  'smspartner.mode': {
    label: 'SMS Partner',
    on: 'Passer les SMS en production ?',
    off: 'Repasser les SMS en simulé ?',
    body: 'Les SMS partiront réellement par SMS Partner, et seront facturés.',
  },
  'telephonie.mode': {
    label: 'Téléphonie 3CX',
    on: 'Passer la téléphonie 3CX en production ?',
    off: 'Repasser la téléphonie 3CX en simulé ?',
    body: 'La page Appels lira les appels qui sonnent et l’état des postes chez 3CX, raccrochera par 3CX, et retrouvera les enregistrements que 3CX archive sur ce serveur.',
  },
  'verification.mode': {
    label: 'Vérification des e-mails (Hunter.io)',
    on: 'Passer la vérification des e-mails en production ?',
    off: 'Repasser la vérification des e-mails en simulée ?',
    body: 'Les adresses e-mail des débiteurs partiront chez Hunter.io pour être vérifiées, l’adresse seule, dans la limite des vérifications du mois ; chaque vérification consomme des crédits du compte Hunter.io du cabinet.',
  },
  'assistant.enabled': {
    label: 'Assistant IA',
    on: 'Mettre l’assistant IA en service ?',
    off: 'Couper l’assistant IA ?',
    body: 'Les fonctions choisies dans Paramètres › Assistant IA enverront des données minimisées au fournisseur, dans la limite du budget.',
  },
};
/**
 * Mode maintenance (request of the user, 12/12/2026), Paramètres techniques › Maintenance: while it is on, the API answers
 * only the Directors and the Developers; everyone else sees the maintenance page. Confirmed either way, with a proof of
 * identity to turn it on, and a line of the audit.
 */
export const MAINTENANCE_SWITCH = {
  on: {
    title: 'Passer Legarec en maintenance ?',
    body: 'Seuls les Directeurs et les Développeurs garderont l’accès. Les autres collaborateurs, les créanciers et les débiteurs verront une page de maintenance ; les envois programmés continuent.',
  },
  off: { title: 'Rouvrir Legarec ?', body: 'Chacun retrouve l’accès à son espace dès maintenant.' },
} as const;
export const isMaintenanceSwitch = (section: string, field: string) => section === 'maintenance' && field === 'enabled';

/** Whether a change of a technical field turns a service on for real. */
export const isServiceMode = (section: string, field: string) => Object.hasOwn(SERVICE_MODES, `${section}.${field}`);
export const turnsOn = (value: string | boolean) => value === true || value === 'Production';

const MODEL = /^[\w.:/-]{1,120}$/u;
/** An address in https: a host, a port, a path; nothing after it. */
const HTTPS = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d{2,5})?(?:\/[\w.~/-]*)?$/iu;
/** The address of the API: https, a host, nothing after it. */
const ORIGIN = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d{2,5})?\/?$/iu;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u;
const REGION = /^[a-z0-9-]{2,40}$/u;
const HOST = /^(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/iu;
const LOGIN = /^[A-Za-z0-9._-]{1,64}$/u;
/** An absolute folder, without `..` nor anything but letters, digits, space, dot, dash and underscore. */
const FOLDER = /^\/(?:[\w. -]+\/?)*$/u;
/** As `ssh-keyscan host | ssh-keygen -lf -` shows it. */
export const SFTP_FINGERPRINT = /^SHA256:[A-Za-z0-9+/]{43}=?$/u;

/** « 0,06 » or « 2.5 »: euros, at most `max`; null when it is not a price. */
export function priceOf(text: string, max: number): number | null {
  const found = /^(\d{1,4})(?:[,.](\d{1,6}))?$/u.exec(text.trim());
  if (!found) return null;
  const price = Number(`${found[1]}.${found[2] ?? '0'}`);
  return price <= max ? price : null;
}

/** The highest price each one may have: a mistake of a comma would spend the budget at once. */
export const PRICE_MAX: Record<string, number> = { 'price-input': 1000, 'price-output': 1000, 'price-transcription': 100 };

/**
 * What cannot be recorded in a field of the services (`section.field`), or null; undefined when the field is not one of
 * them. Empty is allowed wherever it means « not set » (the safe value).
 */
export function serviceFieldProblem(section: string, field: string, value: string): string | null | undefined {
  const text = value.trim();
  switch (`${section}.${field}`) {
    case 'secrets.url':
      return ORIGIN.test(text) ? null : 'Saisissez une adresse en https, par exemple https://api.legarec.fr.';
    case 'assistant.base-url':
      return !text || (HTTPS.test(text) && text.length <= 200) ? null : 'Saisissez une adresse en https, par exemple https://exemple.endpoints.ovh.net/v1.';
    case 'assistant.fast':
    case 'assistant.advanced':
    case 'assistant.transcription-model':
      return !text || MODEL.test(text) ? null : 'Le nom exact du modèle : lettres, chiffres, point, deux-points, tiret ou barre oblique.';
    case 'assistant.price-input':
    case 'assistant.price-output':
    case 'assistant.price-transcription':
      return !text || priceOf(text, PRICE_MAX[field]!) !== null ? null : `Saisissez un prix en euros, par exemple 0.40 (${PRICE_MAX[field]} € au plus).`;
    case 'stockage.bucket':
      return !text || BUCKET.test(text) ? null : 'Lettres minuscules, chiffres et tirets, de 3 à 63 caractères.';
    case 'telephonie.archive-host':
      return !text || HOST.test(text) ? null : 'Saisissez le nom du serveur, par exemple sftp.exemple.fr.';
    case 'telephonie.archive-port':
      return !text || (/^\d{1,5}$/u.test(text) && Number(text) >= 1 && Number(text) <= 65535) ? null : 'Saisissez un port entre 1 et 65535, par exemple 22.';
    case 'telephonie.archive-user':
      return !text || LOGIN.test(text) ? null : 'Lettres, chiffres, point, tiret ou soulignement, 64 caractères au plus.';
    case 'telephonie.archive-folder':
      return !text || (FOLDER.test(text) && text.length <= 200 && !text.includes('..')) ? null : 'Un dossier qui commence par /, par exemple /enregistrements.';
    case 'telephonie.archive-fingerprint':
      return !text || SFTP_FINGERPRINT.test(text) ? null : 'L’empreinte SHA256 du serveur, comme ssh-keygen l’affiche : SHA256:…';
    case 'verification.monthly':
      return /^\d{1,6}$/u.test(text) && Number(text) <= EMAIL_CHECKS_MONTHLY_MAX ? null : 'Saisissez un nombre entier de vérifications, par exemple 100.';
    case 'stockage.region':
      return !text || REGION.test(text) ? null : 'Lettres minuscules, chiffres et tirets, par exemple eu-west-par.';
    default:
      return undefined;
  }
}
