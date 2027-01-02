import { z } from 'zod';
import { atMost, EMAIL_MAX, ID_MAX } from './limits';
import { formatEuros } from './money';

const tone = z.enum(['neutral', 'info', 'success', 'warning', 'danger', 'teal', 'violet', 'marine', 'or']);
export const settingField = z.object({
  id: z.string(),
  kind: z.enum(['text', 'select', 'switch', 'value']),
  label: z.string(),
  description: z.string(),
  value: z.string(),
  checked: z.boolean(),
  options: z.array(z.string()),
  locked: z.boolean(),
  status: z.string().nullable(),
  statusTone: tone,
});
export type SettingField = z.infer<typeof settingField>;
export const settingTable = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.union([z.string(), z.object({ text: z.string(), tone })]))),
});
export type SettingTable = z.infer<typeof settingTable>;
export const settingsHub = z.object({
  canEdit: z.boolean(),
  groups: z.array(
    z.object({
      label: z.string(),
      tiles: z.array(z.object({ id: z.string(), title: z.string(), description: z.string(), icon: z.string(), status: z.string(), statusTone: tone })),
    }),
  ),
});
export type SettingsHub = z.infer<typeof settingsHub>;
export const settingsSection = z.object({
  id: z.string(),
  /** Of what is shown: sent back with a change. */
  version: z.number().int(),
  canEdit: z.boolean(),
  blocks: z.array(z.object({ id: z.string(), title: z.string(), description: z.string(), fields: z.array(settingField) })),
  tables: z.array(settingTable),
  notes: z.array(z.string()),
});
export const settingsVersionQuery = z.object({
  version: z
    .string()
    .regex(/^\d{1,9}$/u)
    .transform(Number),
});
export type SettingsSection = z.infer<typeof settingsSection>;

/** Keys of the services, by the name the API looks for: nothing else is stored (question 110). */
export const SERVICE_SECRETS = {
  RESEND_API_KEY: 'Resend',
  RESEND_WEBHOOK_SECRET: 'Resend (webhooks)',
  MYSENDINGBOX_API_KEY: 'MySendingBox (lettres recommandées)',
  MYSENDINGBOX_TEST_API_KEY: 'MySendingBox (test)',
  LAPOSTE_API_KEY: 'La Poste (suivi des lettres recommandées)',
  S3_ACCESS_KEY: 'OVHcloud Object Storage (fichiers)',
  S3_SECRET_KEY: 'OVHcloud Object Storage (fichiers)',
  OVH_API_APP_KEY: 'API OVHcloud (boîtes e-mail)',
  OVH_API_APP_SECRET: 'API OVHcloud (boîtes e-mail)',
  OVH_API_CONSUMER_KEY: 'API OVHcloud (boîtes e-mail)',
  SMSPARTNER_API_KEY: 'SMS Partner',
  COLLECTION_MAILBOX_PASSWORD: 'Boîte recouvrement@ (lecture)',
  TCX_API_CLIENT_ID: '3CX (API Call Control)',
  TCX_API_CLIENT_SECRET: '3CX (API Call Control)',
  IA_API_KEY: 'IA',
  /** The dedicated account read through GoCardless Bank Account Data (17/12/2026): read-only, never a payment. */
  GOCARDLESS_SECRET_ID: 'GoCardless Bank Account Data (lecture du compte dédié)',
  GOCARDLESS_SECRET_KEY: 'GoCardless Bank Account Data (lecture du compte dédié)',
  /**
   * The key of the enrichment service of this machine (19/12/2026), sent by the API alone: it was in /etc/legarec/api.env,
   * which still serves while none is saved here.
   */
  ENRICHMENT_API_KEY: 'Enrichissement (service de la machine)',
  /** The e-mails and phones a company publishes, proposed in the tab « Contacts » of a debtor (22/12/2026). */
  SOCIETE_CONTACTS_API_KEY: 'Société Contacts (contacts des entreprises)',
} as const;
export type ServiceSecret = keyof typeof SERVICE_SECRETS;
/** Drawn by the API: renewed, never typed nor revoked (question 108). */
export const INTERNAL_SECRETS = {
  MAILBOX_SECRETS_KEY: 'Boîtes OVH (chiffrement des mots de passe)',
  ACCESS_CODE_KEY: 'Codes d’accès (chiffrement)',
  LOOKUP_KEY: 'Liens et identifiants (empreintes)',
  /** Seals each signature of a plan and digests its one-time codes (question 449). */
  PLAN_SEAL_KEY: 'Échéanciers signés (scellement)',
} as const;
export type InternalSecret = keyof typeof INTERNAL_SECRETS;
/** What stops without each key, in words (02/01/2027): « utilisé jamais », shown until then, was never counted. */
export const SECRET_USES: Record<ServiceSecret | InternalSecret, string> = {
  RESEND_API_KEY: 'Envoie les e-mails automatiques : relances, codes, invitations, rapports',
  RESEND_WEBHOOK_SECRET: 'Reçoit le suivi des e-mails : remis, refusés',
  MYSENDINGBOX_API_KEY: 'Envoie les courriers et les lettres recommandées',
  MYSENDINGBOX_TEST_API_KEY: 'Envoie les courriers de test, en mode Test seulement',
  LAPOSTE_API_KEY: 'Suit les lettres recommandées',
  S3_ACCESS_KEY: 'Range les fichiers chez OVHcloud, avec S3_SECRET_KEY',
  S3_SECRET_KEY: 'Range les fichiers chez OVHcloud, avec S3_ACCESS_KEY',
  OVH_API_APP_KEY: 'Crée et modifie les boîtes e-mail, avec les deux autres clés OVH',
  OVH_API_APP_SECRET: 'Crée et modifie les boîtes e-mail, avec les deux autres clés OVH',
  OVH_API_CONSUMER_KEY: 'Crée et modifie les boîtes e-mail, avec les deux autres clés OVH',
  SMSPARTNER_API_KEY: 'Envoie les SMS et reçoit les réponses',
  COLLECTION_MAILBOX_PASSWORD: 'Lit les e-mails reçus par recouvrement@',
  TCX_API_CLIENT_ID: 'Relie les appels 3CX, avec TCX_API_CLIENT_SECRET',
  TCX_API_CLIENT_SECRET: 'Relie les appels 3CX, avec TCX_API_CLIENT_ID',
  IA_API_KEY: 'Fait fonctionner l’assistant IA',
  GOCARDLESS_SECRET_ID: 'Lit le compte dédié, avec GOCARDLESS_SECRET_KEY',
  GOCARDLESS_SECRET_KEY: 'Lit le compte dédié, avec GOCARDLESS_SECRET_ID',
  ENRICHMENT_API_KEY: 'Complète les fiches des débiteurs',
  SOCIETE_CONTACTS_API_KEY: 'Propose les contacts publiés par une entreprise',
  MAILBOX_SECRETS_KEY: 'Chiffre les mots de passe des boîtes e-mail',
  ACCESS_CODE_KEY: 'Chiffre les codes d’accès des débiteurs',
  LOOKUP_KEY: 'Protège les liens et les identifiants',
  PLAN_SEAL_KEY: 'Scelle les échéanciers signés',
};
const names = <T extends object>(of: T) => Object.keys(of) as [keyof T & string, ...(keyof T & string)[]];
export const serviceSecret = z.enum(names(SERVICE_SECRETS), { error: 'Choisissez le secret.' });
const secretName = z.enum([...names(SERVICE_SECRETS), ...names(INTERNAL_SECRETS)]);
const secretValue = z.string().min(1, { error: 'Saisissez la valeur.' }).max(4096, atMost(4096));

/** The keys « Tester » can check at their provider without anything being counted (30/12/2026). */
const TESTED_SECRETS: readonly string[] = ['SOCIETE_CONTACTS_API_KEY'] satisfies ServiceSecret[];
export const canTestSecret = (name: string) => TESTED_SECRETS.includes(name);
/** What the provider said of a key: UNKNOWN when it gave no answer that settles it. */
export const secretTestOutcome = z.enum(['RUNNING', 'ACCEPTED', 'REFUSED', 'SUBSCRIPTION', 'QUOTA', 'UNKNOWN']);
export type SecretTestOutcome = z.infer<typeof secretTestOutcome>;

/** Secrets are write-only: the API never returns any part of a value. */
export const secretItem = z.object({
  id: z.string(),
  name: secretName,
  internal: z.boolean(),
  service: z.string(),
  environment: z.string(),
  used: z.string(),
  rotated: z.string(),
  status: z.enum(['VALID', 'EXPIRING', 'REVOKE_PENDING', 'REVOKED']),
  /** The last « Tester » of this value; null when it was never tested. */
  test: z.object({ outcome: secretTestOutcome, at: z.string() }).nullable(),
});
export type SecretItem = z.infer<typeof secretItem>;
export const secretsData = z.object({ items: z.array(secretItem) });
/** The signing secret of a webhook (Svix): `whsec_` then the key in base64, without a space nor a line break. */
const WEBHOOK_SECRET = /^whsec_(?:[A-Za-z0-9+/]{4}){3,}(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})$/u;
/** Values whose shape is known: a value pasted wrong is refused at once, instead of making the service fail silently. */
const SECRET_FORMATS: Partial<Record<ServiceSecret, { pattern: RegExp; message: string }>> = {
  RESEND_WEBHOOK_SECRET: {
    pattern: WEBHOOK_SECRET,
    message: 'Collez le secret de signature du webhook Resend en entier, sans espace : il commence par « whsec_ ».',
  },
};
/** Why a value cannot be the secret it is given for, or null when nothing is known against it. */
export function secretValueIssue(name: string, value: string): string | null {
  const format = SECRET_FORMATS[name as ServiceSecret];
  return format && !format.pattern.test(value) ? format.message : null;
}
export const newSecret = z
  .object({
    name: serviceSecret,
    value: secretValue,
    rotation: z.enum(['90', '30', 'MANUAL']),
  })
  .superRefine(({ name, value }, context) => {
    const issue = secretValueIssue(name, value);
    if (issue) context.addIssue({ code: 'custom', path: ['value'], message: issue });
  });

/** The new value, created at the service and pasted here (question 109); none for an internal key, which the API draws. */
export const renewedSecret = z.object({ value: secretValue.optional() });

/**
 * What a service account may do (lot X, 07/12/2026): a closed list, one scope per family of `/service` routes. `STATUS`
 * alone for now, the check of the connection; the others come with their routes (question 395).
 */
export const SERVICE_SCOPES = {
  STATUS: 'Contrôle de la connexion',
} as const;
export type ServiceScope = keyof typeof SERVICE_SCOPES;
export const serviceScope = z.enum(names(SERVICE_SCOPES), { error: 'Choisissez une portée de la liste.' });
export const SERVICE_ACCOUNT_NAME_MAX = 60;
export const newServiceAccount = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Saisissez un nom.' })
    .max(SERVICE_ACCOUNT_NAME_MAX, atMost(SERVICE_ACCOUNT_NAME_MAX))
    .regex(/^[^\p{C}]*$/u, { error: 'Le nom ne peut contenir que des caractères affichables.' }),
  scopes: z
    .array(serviceScope)
    .min(1, { error: 'Choisissez au moins une portée.' })
    .max(Object.keys(SERVICE_SCOPES).length, atMost(Object.keys(SERVICE_SCOPES).length))
    .refine((scopes) => new Set(scopes).size === scopes.length, { error: 'Chaque portée ne se choisit qu’une fois.' }),
});
/** The token is never sent back: only when it was drawn, by the answer that drew it. */
export const serviceAccountItem = z.object({
  id: z.string(),
  name: z.string(),
  scopes: z.array(serviceScope),
  createdBy: z.string(),
  created: z.string(),
  renewed: z.string(),
  used: z.string(),
});
export type ServiceAccountItem = z.infer<typeof serviceAccountItem>;
export const serviceAccountsData = z.object({ items: z.array(serviceAccountItem) });
/** Drawn by the API and returned once, never again: `lgs_` then 43 signs. */
export const issuedServiceToken = z.object({ token: z.string() });
/** `GET /service/whoami`: the account that calls, for n8n to check its credential. */
export const serviceWhoami = z.object({ id: z.string(), name: z.string(), scopes: z.array(serviceScope) });

/** Reasons OVH refused a change of a mailbox, ours and never what OVH said (10/12/2026). */
export const mailboxProblem = z.enum(['ADDRESS_EXISTS', 'REFUSED', 'RIGHTS', 'NOT_FOUND', 'TOO_MANY', 'UNREACHABLE']);
export type MailboxProblem = z.infer<typeof mailboxProblem>;
/** Why the last reading of a mailbox failed (02/01/2027), ours and never what the server said. */
export const mailboxReadError = z.enum(['NO_PASSWORD', 'PASSWORD_REFUSED', 'UNREACHABLE', 'FAILED']);
export type MailboxReadError = z.infer<typeof mailboxReadError>;
/** Each reason in French, with what to do, for the web, the desktop and the phone. */
export const mailboxReadText = (error: MailboxReadError, isProtected: boolean): string => {
  const set = isProtected ? 'saisissez son mot de passe dans Secrets et clés (« Boîte recouvrement@ (lecture) »)' : 'changez son mot de passe avec « Gérer »';
  switch (error) {
    case 'NO_PASSWORD':
      return `Aucun mot de passe enregistré : ${set}.`;
    case 'PASSWORD_REFUSED':
      return `Mot de passe refusé par OVH : ${set}.`;
    case 'UNREACHABLE':
      return 'Le serveur de messagerie OVH ne répond pas. Rien à changer : la lecture est retentée toutes les 5 minutes.';
    case 'FAILED':
      return 'Lecture interrompue par une erreur de l’application. Elle est retentée toutes les 5 minutes ; si cela dure, prévenez le Développeur.';
  }
};
export const mailbox = z.object({
  id: z.string(),
  address: z.email(),
  holder: z.string().nullable(),
  kind: z.enum(['MEMBER', 'FUNCTION', 'SHARED']),
  usedMb: z.number().int(),
  sizeMb: z.number().int(),
  /** PENDING: asked here, not yet done at OVH (lot R). REMOVING: its removal asked, not yet done at OVH (10/12/2026). */
  connection: z.enum(['OK', 'PENDING', 'PASSWORD_NEEDED', 'ERROR', 'REMOVING']),
  protected: z.boolean(),
  /** Why OVH refused the last change, when it did: the screen says why and what to do. */
  problem: mailboxProblem.nullable(),
  /** Its removal was asked: refused by OVH when `problem` says so. */
  removing: z.boolean(),
  /** « Supprimer la boîte »: never recouvrement@, never that of a collaborator still active or invited. */
  removable: z.boolean(),
  redirections: z.array(z.object({ id: z.string(), to: z.email() })),
  autoReply: z.object({ text: z.string(), until: z.string().nullable() }).nullable(),
  /** When its password was last drawn here (« 05/12/2026 10:12 »): null, never, or found at OVH. */
  passwordChangedOn: z.string().nullable().optional(),
  /** Its reading by IMAP: when it last worked, why it fails, whether it is late (30 minutes), the last message left at OVH within a week. */
  reading: z.object({ lastOn: z.string().nullable(), error: mailboxReadError.nullable(), late: z.boolean(), skippedOn: z.string().nullable() }).optional(),
});
export type Mailbox = z.infer<typeof mailbox>;
export const mailboxesData = z.object({
  items: z.array(mailbox),
  sizes: z.array(z.number().int()),
  holders: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Mailboxes asked for when a collaborator was invited. */
  requests: z.array(
    z.object({
      id: z.string(),
      holder: z.string(),
      local: z.string(),
      requestedBy: z.string(),
      /** A live mailbox already has this address, not the collaborator's (11/12/2026): it can only be refused. */
      taken: z.boolean().optional(),
    }),
  ),
  history: z.array(z.object({ id: z.string(), when: z.string(), who: z.string(), onBehalfOf: z.string().nullable(), what: z.string() })),
});
/** Generated by the API and returned once, never again. */
export const issuedPassword = z.object({ password: z.string() });
/**
 * Shared and technical addresses: never the mailbox nor the login of one person. `administratif` left the list on
 * 07/12/2026, at the request of the firm: it may be the account of a person.
 */
const RESERVED = ['recouvrement', 'dpo', 'support', 'contact', 'ne-pas-repondre', 'no-reply', 'postmaster', 'abuse', 'admin', 'root'];
export const isReservedAddress = (local: string) => RESERVED.includes(local.trim().toLowerCase());
export const newMailbox = z
  .object({
    local: z.string().regex(/^[a-z0-9](?:[a-z0-9.-]{0,30}[a-z0-9])?$/u, { error: 'Lettres minuscules, chiffres, point ou tiret, par exemple cl.' }),
    holderId: z.string().max(ID_MAX).nullable(),
    sizeMb: z.number().int().positive().max(1_000_000),
  })
  .refine((value) => value.local !== 'recouvrement' && (value.holderId === null || !isReservedAddress(value.local)), {
    path: ['local'],
    error: 'Cette adresse est réservée au cabinet.',
  });
export const redirectionTarget = z.email({ error: 'Saisissez une adresse e-mail valide.' }).max(EMAIL_MAX, atMost(EMAIL_MAX));

export const gdprRegistry = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      receivedOn: z.string(),
      dueOn: z.string(),
      daysLeft: z.number().int(),
      kind: z.enum(['ACCESS', 'RECTIFICATION', 'OBJECTION', 'ERASURE']),
      debtor: z.string(),
      caseId: z.string(),
      origin: z.string(),
      status: z.enum(['OPEN', 'ANSWERED', 'REFUSED']),
    }),
  ),
});
export type GdprRequest = z.infer<typeof gdprRegistry>['items'][number];
export const gdprExport = z.object({ fileName: z.string(), content: z.unknown() });
/** What an erasure would anonymize, and what stands in its way (article 17.3 of the RGPD). */
export const gdprErasureBlocker = z.enum(['OPEN_CASE', 'PAYMENT_PENDING', 'NOT_REMITTED', 'REQUEST_CLOSED']);
/**
 * `digest`: a fingerprint of the cases shown, sent back with the confirmation. `homonyms`: other individuals with the same
 * name, never put together with this one (a line per creditor may be the same person), only counted; `warning` says it.
 */
export const gdprErasure = z.object({
  cases: z.number().int(),
  digest: z.string(),
  blockers: z.array(gdprErasureBlocker),
  homonyms: z.number().int(),
  warning: z.string().nullable(),
});

/** The journal of the assistant (Paramètres › Assistant IA): Director and Developer only (question 178). */
export const AI_JOURNAL_PAGE = 25;
export const aiJournalQuery = z.object({
  page: z
    .string()
    .regex(/^\d{1,5}$/u)
    .transform(Number)
    .refine((page) => page >= 1)
    .optional(),
  /** Lines per page, as the other lists offer them. */
  size: z.enum(['25', '50', '100']).transform(Number).optional(),
});
export const AI_FEATURE_LABELS = {
  CASE_SUMMARY: 'Synthèse du dossier',
  EMAIL_TRIAGE: 'Tri d’un e-mail',
  EMAIL_DRAFT: 'Brouillon de réponse',
  SMS_DRAFT: 'Brouillon de réponse SMS',
  CALL_SUMMARY: 'Résumé d’un appel',
  IMPORT_COLUMNS: 'Colonnes d’un import',
  REPORT_COMMENT: 'Commentaire du rapport',
  CREDITOR_REPORT: 'Rapport rédigé au créancier',
  REPORT_TEMPLATE: 'Modèle de rapport',
  CREDITOR_REQUEST_DRAFT: 'Brouillon de demande au créancier',
  EMAIL_SUBJECT: 'Objet d’un e-mail',
  CASE_NOTE_DRAFT: 'Note de suivi',
} as const;
export const AI_OUTCOME_LABELS = {
  SUGGESTED: 'Proposée',
  REFUSED_BY_GUARD: 'Refusée par un garde-fou',
  FAILED: 'Échec',
  OVER_BUDGET: 'Budget atteint',
} as const;
export const AI_DECISION_LABELS = {
  PENDING: 'En attente',
  ACCEPTED: 'Acceptée',
  MODIFIED: 'Modifiée',
  IGNORED: 'Ignorée',
  REPORTED: 'Signalée',
} as const;
export const aiJournal = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      feature: z.enum([
        'CASE_SUMMARY',
        'EMAIL_TRIAGE',
        'EMAIL_DRAFT',
        'SMS_DRAFT',
        'CALL_SUMMARY',
        'IMPORT_COLUMNS',
        'REPORT_COMMENT',
        'CREDITOR_REPORT',
        'REPORT_TEMPLATE',
        'CREDITOR_REQUEST_DRAFT',
        'EMAIL_SUBJECT',
        'CASE_NOTE_DRAFT',
      ]),
      /** Null for whoever may not read the case (the Developer). */
      caseReference: z.string().nullable(),
      /** What was sent, in short: counts, never the text. */
      input: z.string(),
      model: z.string().nullable(),
      promptVersion: z.string(),
      outcome: z.enum(['SUGGESTED', 'REFUSED_BY_GUARD', 'FAILED', 'OVER_BUDGET']),
      decision: z.enum(['PENDING', 'ACCEPTED', 'MODIFIED', 'IGNORED', 'REPORTED']),
      /** Who decided, or who asked; null when the application made it after an event and nobody has decided yet. */
      colleague: z.string().nullable(),
      tokens: z.number().int().nonnegative(),
      /** In millionths of a euro. */
      costMicro: z.number().int().nonnegative(),
    }),
  ),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  /** The last 30 days: suggestions made, and how they were decided. */
  last30Days: z.object({
    suggested: z.number().int().nonnegative(),
    accepted: z.number().int().nonnegative(),
    modified: z.number().int().nonnegative(),
    ignored: z.number().int().nonnegative(),
    reported: z.number().int().nonnegative(),
  }),
  /** What this month has cost so far, every case included, in millionths of a euro: shown beside the budget. */
  monthSpentMicro: z.number().int().nonnegative(),
});
export type AiJournal = z.infer<typeof aiJournal>;
export type AiJournalEntry = AiJournal['items'][number];
/** `0.0042 €`: the cost of a call, in euros (decimal point, 13/12/2026). */
export const formatMicroEuros = (micro: number) => formatEuros(micro / 1_000_000, { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/**
 * « Signature des courriers » (questions 308 and 378, 07/12/2026), in Paramètres › Cabinet: the « Directeur signataire »,
 * chosen by a Director among the Directors in office (by default the one created first), and the image of the signature of
 * each Director, put by that Director: the letters carry that of the Directeur signataire, once found clean by the antivirus.
 */
export const FIRM_SIGNATURE_MAX_BYTES = 2 * 1024 * 1024;
const directorChoice = z.object({ id: z.string(), name: z.string(), image: z.boolean() });
export const firmSignature = z.object({
  /** A Director: chooses the Directeur signataire and puts the firm's image, one for all the Directors (13/12/2026). */
  canChoose: z.boolean(),
  directors: z.array(directorChoice),
  /** `chosen`: chosen in this setting; false when it is the Director in office created first. Null without any Director. */
  signer: directorChoice.extend({ chosen: z.boolean() }).nullable(),
  /** The firm's image, for a Director: the one in use, and a newer one not used (yet), whoever put them. Null for the others. */
  own: z
    .object({
      shown: z.object({ on: z.iso.date(), size: z.string() }).nullable(),
      latest: z.object({ on: z.iso.date(), status: z.enum(['PENDING', 'INFECTED', 'FAILED']) }).nullable(),
    })
    .nullable(),
});
export type FirmSignature = z.infer<typeof firmSignature>;
/** `current`: the Directeur signataire shown when the choice was confirmed; 409 if it changed meanwhile. */
export const firmSignerBody = z.object({ directorId: z.uuid(), current: z.uuid().nullable() });
/** A PNG or a JPEG as the whole body, 2 Mo at most: its real type is checked by the API. */
export const signatureImageBody = z.custom<Uint8Array>(
  (value) => value instanceof Uint8Array && value.byteLength > 0 && value.byteLength <= FIRM_SIGNATURE_MAX_BYTES,
  { error: 'Cette image est vide ou dépasse 2 Mo.' },
);
