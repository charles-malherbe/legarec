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
  // The licence of 3CX of the firm (request of the user, 19/12/2026): with 8 extensions, the Call Control API and its two
  // keys; with 4, no API, nothing is asked of 3CX. « Licence 8 postes, avec clé d’API » until it is changed.
  TCX_LICENCE: 'technical.telephonie.licence',
  // The BODACC asked for the debtors (request of the user, 17/12/2026): the SIREN of a company alone, to the open API of the
  // DILA, without a key. On until it is turned off; outside production the answers are made up, whatever it says.
  BODACC_ENABLED: 'technical.bodacc.enabled',
  // The dedicated account read through GoCardless Bank Account Data (17/12/2026): « Simulé » until it is changed.
  BANK_ENV: 'technical.banque.mode',
  // The pointing of the credits on the invoices (request of the user, 18/12/2026): « Désactivé » until it is changed; the
  // gap still proposed as « petit écart », 5,00 € until it is changed.
  BANK_MATCHING: 'technical.banque.pointage',
  BANK_TOLERANCE: 'technical.banque.ecart',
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
} as const;
export type ServiceSettingName = keyof typeof SERVICE_SETTINGS;

/** The choices of a mode: the safe one first, which is the value until it is changed. */
export const SERVICE_MODE_OPTIONS = { test: ['Test', 'Production'], simulated: ['Simulé', 'Production'] };
/**
 * The licences of 3CX the firm may hold (19/12/2026), the one with the API first: the value until it is changed, so that
 * nothing changes for an installation that already has its keys.
 */
export const TCX_LICENCES = ['Licence 8 postes, avec clé d’API', 'Licence 4 postes, sans clé d’API'] as const;
/** Whether the licence recorded gives the Call Control API of 3CX: anything but the 4 extensions does. */
export const tcxApiOf = (value: unknown): boolean => value !== TCX_LICENCES[1];
/** The provider of the AI, as the screen says it, and as the API knows it. */
export const AI_PROVIDERS = { 'Compatible OpenAI': 'openai-compatible', Anthropic: 'anthropic', 'Simulé (hors production)': 'simulated' } as const;

/**
 * The modes that engage (`section.field` of Paramètres techniques): a `Confirm` with its summary before they are
 * recorded, a proof of identity before one is put in production, a line of the audit either way.
 */
export const SERVICE_MODES: Record<
  string,
  {
    label: string;
    on: string;
    off: string;
    body: string;
    /** What is said when it is turned back; a sentence for every service otherwise. */
    offBody?: string;
    /** The button that confirms it is turned on; « Confirmer la mise en production » otherwise. */
    confirmOn?: string;
    /** The line of the journal of the simulation, on then back; « en production » and « hors production » otherwise. */
    said?: readonly [string, string];
  }
> = {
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
    body: 'Avec la licence 8 postes, la page Appels lira les appels qui sonnent et l’état des postes chez 3CX, raccrochera par 3CX, et retrouvera les enregistrements que 3CX archive sur ce serveur. Avec la licence 4 postes, rien n’est demandé à 3CX : les appels partent de l’application 3CX.',
  },
  // The licence of 3CX (19/12/2026): the one with the API turns its use on, as a mode put in production.
  'telephonie.licence': {
    label: 'Licence 3CX',
    on: 'Passer à la licence 8 postes, avec clé d’API ?',
    off: 'Passer à la licence 4 postes, sans clé d’API ?',
    body: 'En production, la page Appels passera par l’API Call Control de 3CX, avec les deux clés et l’adresse de Secrets et clés : appels entrants, état des postes, raccrochage et enregistrements.',
    offBody:
      'Legarec ne demandera plus rien à 3CX : les appels partiront de l’application 3CX, sans fenêtre d’appel entrant, sans état des postes ni raccrochage depuis Legarec, et aucun enregistrement ne sera cherché ni écouté depuis Legarec. Les deux clés et l’adresse du standard ne servent plus.',
    confirmOn: 'Confirmer la licence 8 postes',
    said: ['licence 8 postes, avec clé d’API', 'licence 4 postes, sans clé d’API'],
  },
  'bodacc.enabled': {
    label: 'BODACC',
    on: 'Activer la lecture du BODACC pour les débiteurs ?',
    off: 'Couper la lecture du BODACC pour les débiteurs ?',
    body: 'Le SIREN des entreprises débitrices, seul, part vers l’API ouverte du BODACC (DILA) à l’ouverture d’un dossier, chaque semaine tant qu’un dossier est en cours, et sur « Actualiser ». Coupée, aucune annonce n’est lue pour un débiteur et aucun score n’est calculé ; la veille quotidienne des procédures collectives continue.',
  },
  'banque.pointage': {
    label: 'Pointage automatique des virements',
    on: 'Passer le pointage des virements en automatique ?',
    off: 'Repasser le pointage des virements en propositions ?',
    body: 'Un virement qui nomme une seule facture, ou qui vient d’un payeur reconnu pour le montant exact d’une seule facture, sera pointé par l’application quand un virement « À rapprocher » du même montant attend sur le dossier, après dix minutes pendant lesquelles il peut être annulé. Jamais quand plusieurs factures restent possibles.',
  },
  'banque.mode': {
    label: 'Lecture de la banque (GoCardless)',
    on: 'Passer la lecture de la banque en production ?',
    off: 'Repasser la lecture de la banque en simulée ?',
    body: 'Le compte dédié sera lu par GoCardless Bank Account Data, avec l’accord donné à la banque par le Directeur dans Trésorerie › Banque : date, montant, nom de l’émetteur et libellé de chaque opération. Aucun paiement ne peut être lancé.',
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
/** « Début programmé » (17/12/2026): Legarec closes by itself at that moment; confirmed, proved and audited the same way. */
export const MAINTENANCE_SCHEDULE = {
  title: 'Programmer la maintenance ?',
  body: 'À la date et à l’heure choisies, seuls les Directeurs et les Développeurs garderont l’accès. Les autres collaborateurs et les créanciers sont prévenus par un bandeau avant le début ; les envois programmés continuent.',
} as const;
export const isMaintenanceSwitch = (section: string, field: string) => section === 'maintenance' && field === 'enabled';

/** Whether a change of a technical field turns a service on for real. */
export const isServiceMode = (section: string, field: string) => Object.hasOwn(SERVICE_MODES, `${section}.${field}`);
export const turnsOn = (value: string | boolean) => value === true || value === 'Production' || value === 'Automatique' || value === TCX_LICENCES[0];

const MODEL = /^[\w.:/-]{1,120}$/u;
/** An address in https: a host, a port, a path; nothing after it. */
const HTTPS = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d{2,5})?(?:\/[\w.~/-]*)?$/iu;
/** The address of the API: https, a host, nothing after it. */
const ORIGIN = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d{2,5})?\/?$/iu;
/** An address of the firm: the messages of the public site never leave for another one (26/12/2026). */
const FIRM_ADDRESS = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?@legarec\.fr$/iu;
/** Longest text of the public site typed in « Site vitrine ». */
export const SITE_TEXT_MAX = 300;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u;
const REGION = /^[a-z0-9-]{2,40}$/u;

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
    case 'banque.ecart':
      return !text || priceOf(text, 100) !== null ? null : 'Saisissez un montant en euros, par exemple 5,00 (100 € au plus).';
    case 'stockage.region':
      return !text || REGION.test(text) ? null : 'Lettres minuscules, chiffres et tirets, par exemple eu-west-par.';
    case 'site.recipient':
    case 'site.email':
      return FIRM_ADDRESS.test(text) ? null : 'Saisissez une adresse @legarec.fr, par exemple contact@legarec.fr.';
    case 'site.insurance':
    case 'site.mediator':
    case 'site.retention':
      return text.length <= SITE_TEXT_MAX ? null : `${SITE_TEXT_MAX} caractères au plus.`;
    default:
      return undefined;
  }
}
