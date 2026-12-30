import { getCountries, parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { z } from 'zod';
import { callOutcome, type CallOutcome } from './calls';
import { atMost, EMAIL_MAX, ID_MAX } from './limits';
import { AMOUNT_MAX, cents } from './money';

export const coordinateKind = z.enum(['PHONE', 'EMAIL']);
export const coordinateStatus = z.enum(['VERIFIED', 'INVALID', 'UNVERIFIED', 'NEW', 'PENDING']);
export const coordinate = z.object({
  id: z.string(),
  kind: coordinateKind,
  label: z.string(),
  value: z.string(),
  status: coordinateStatus,
  primary: z.boolean(),
  note: z.string(),
});
export type Coordinate = z.infer<typeof coordinate>;
export const coordinateSource = z.enum(['CALL', 'IMPORT', 'DOCUMENT', 'CREDITOR', 'DIRECTORY']);
/** The origins a colleague chooses; DIRECTORY comes with a proposal of Société Contacts (22/12/2026). */
export const TYPED_SOURCES = ['CALL', 'IMPORT', 'DOCUMENT', 'CREDITOR'] as const;
export const SOURCE_LABELS: Record<z.infer<typeof coordinateSource>, string> = {
  CALL: 'Donnée pendant l’appel',
  IMPORT: 'Erreur de saisie à l’import',
  DOCUMENT: 'Document du débiteur',
  CREDITOR: 'Transmise par le créancier',
  DIRECTORY: 'Société Contacts',
};

export const callTarget = z.object({
  caseId: z.string(),
  /**
   * PROMISE: the last promise of payment of the case, its day passed without the money (07/12/2026). CAMPAIGN: a case of
   * the campaign of calls chosen on the page (question 242), after what the day asks.
   */
  kind: z.enum(['CALL', 'CALLBACK', 'MISSED', 'PROMISE', 'CAMPAIGN']),
  debtor: z.string(),
  siret: z.string(),
  creditor: z.string(),
  creditorId: z.string(),
  /** The active accounts of the creditor's space, told of « Demander l'avis du créancier » (07/12/2026): 0, nobody to ask. */
  creditorAccounts: z.number().int().nonnegative(),
  /** « Échéancier sans accord » of the mandate of the case (17/12/2026), else of Paramètres: beyond, the plan goes for approval. */
  planMonths: z.number().int().positive(),
  contact: z.string(),
  role: z.string(),
  amount: cents,
  daysLate: z.number().int(),
  reference: z.string(),
  reason: z.string(),
  slot: z.string(),
  priority: z.enum(['HIGH', 'MEDIUM', 'NORMAL']),
  coordinates: z.array(coordinate),
  coordinateHistory: z.array(z.object({ when: z.string(), text: z.string() })),
  invoices: z.array(z.object({ number: z.string(), due: z.iso.date(), amount: cents })),
  note: z.string(),
  doneOutcome: callOutcome.nullable(),
  history: z.array(z.object({ channel: z.string(), text: z.string(), when: z.string() })),
  /**
   * The assistant is preparing the summary of the last call of the caller on this case (07/12/2026): « Résumer » was
   * pressed less than 5 minutes ago, and no proposal has come yet. The screen waits for `ai`.
   */
  aiPending: z.boolean(),
  /** « Résumer » was pressed for the last call of the caller on this case (question 362): never asked at the hang-up. */
  aiAsked: z.boolean(),
  /** The sheet proposed by the assistant after the last call of the caller on this case, while nobody has decided on it. */
  ai: z
    .object({
      lines: z.array(z.object({ who: z.string(), text: z.string() })),
      chips: z.array(z.string()),
      summary: z.string(),
      outcome: callOutcome,
      facts: z.array(z.object({ k: z.string(), v: z.string() })),
      amount: cents.nullable(),
      date: z.iso.date().nullable(),
      invoices: z.array(z.string()),
    })
    .nullable(),
});
export type CallTarget = z.infer<typeof callTarget>;
export const callsData = z.object({
  /** The name of the campaign chosen, or « Appels du jour » without one (question 242). */
  campaign: z.string(),
  /** The campaign chosen (`?campaign=`), null for the calls of the day or for a campaign archived since. */
  campaignId: z.string().nullable(),
  line: z.string(),
  extension: z.string().nullable(),
  /** Paramètres techniques › Secrets et clés: the address of the 3CX instance, null until typed. */
  pbxUrl: z.url({ protocol: /^https$/u }).nullable(),
  tcx: z.enum(['CONNECTED', 'DOWN']),
  /**
   * The licence of 3CX in Paramètres techniques › Téléphonie (19/12/2026). WITHOUT_API (4 extensions): the call leaves from
   * the 3CX app by the `tel:` link, and Legarec follows nothing of it at 3CX (no incoming call, no state of the extensions,
   * no hang-up, no recording). WITH_API (8 extensions): the Call Control API, as before.
   */
  licence: z.enum(['WITH_API', 'WITHOUT_API']),
  /**
   * After a call whose recording was announced, the assistant transcribes it and proposes its sheet (Paramètres ›
   * Assistant IA, « Transcription et résumé des appels »; the AI and its transcription configured, 3CX reached).
   */
  aiAfterCall: z.boolean(),
  targets: z.array(callTarget),
  active: z.object({ caseId: z.string(), seconds: z.number().int(), announced: z.boolean(), phone: z.string() }).nullable(),
  colleagues: z.array(z.object({ extension: z.string(), name: z.string(), state: z.string(), available: z.boolean() })),
  stats: z.object({
    calls: z.number().int(),
    target: z.number().int(),
    reached: z.number().int(),
    promises: z.string(),
    duration: z.string(),
    corrected: z.number().int(),
  }),
  /**
   * In production while Paramètres techniques › Téléphonie is « Simulé » (11/12/2026): the page shows its examples in place
   * of the queue, nothing is dialled nor recorded on a case. The queue is then left empty.
   */
  demo: z.boolean(),
});

/**
 * Campaigns of calls (question 242, answered on 07/12/2026): a name and who it gathers. A case of a campaign is an open
 * case, its first letter sent, neither in dispute, nor in litigation, nor under a plan that runs, whose oldest invoice
 * unpaid is late by `minDaysLate` days at least, of `creditorId` if one is given, for `minAmount` at least if one is given.
 */
export const CALL_CAMPAIGN_NAME_MAX = 60;
export const CALL_CAMPAIGN_DAYS_MAX = 3650;
/** The calls of the day, without a campaign: the name the page gives them. */
export const DAY_CALLS = 'Appels du jour';
export const callsQuery = z.object({ campaign: z.uuid().optional().catch(undefined) });
export const callCampaign = z.object({
  id: z.string(),
  name: z.string(),
  minDaysLate: z.number().int(),
  minAmount: cents.nullable(),
  creditorId: z.string().nullable(),
  creditor: z.string().nullable(),
  /** Who made it (« Nora PETIT pour le compte de Marie DUBREUIL » when the delegated Developer made it, question 410), and when (« 07/12/2026 »). */
  author: z.string(),
  created: z.string(),
});
export type CallCampaign = z.infer<typeof callCampaign>;
export const callCampaigns = z.object({
  /**
   * Whoever calls creates and archives the campaigns (question 427), the Developer under the administrative delegation for the
   * Director (question 410).
   */
  canManage: z.boolean(),
  campaigns: z.array(callCampaign),
  /** The creditors a campaign may be limited to: given to those who create one only. */
  creditors: z.array(z.object({ id: z.string(), name: z.string() })),
});
export const newCallCampaign = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Donnez un nom à la campagne.' })
    .max(CALL_CAMPAIGN_NAME_MAX, atMost(CALL_CAMPAIGN_NAME_MAX))
    .refine((value) => !/[\r\n]/u.test(value), { error: 'Le nom tient sur une ligne.' }),
  minDaysLate: z
    .number()
    .int()
    .min(0, { error: 'Indiquez un nombre de jours positif.' })
    .max(CALL_CAMPAIGN_DAYS_MAX, { error: `Pas plus de ${CALL_CAMPAIGN_DAYS_MAX.toLocaleString('fr-FR')} jours.` }),
  minAmount: cents.min(1, { error: 'Indiquez un montant positif.' }).max(AMOUNT_MAX, { error: 'Ce montant dépasse 20 000 000 €.' }).nullable(),
  creditorId: z.string().max(ID_MAX).nullable(),
});
export const callCampaignArchive = z.object({ archived: z.boolean() });

/** The window of an incoming call from a known number, or nothing (polled every 5 seconds). */
/** The transcription of a call (question 396): read by the Director and the manager, each reading audited. */
export const callTranscript = z.object({ text: z.string() });

export const incomingCall = z.object({
  call: z
    .object({
      caseId: z.string(),
      name: z.string(),
      company: z.string(),
      phone: z.string(),
      reference: z.string(),
      siret: z.string().nullable().optional(),
      creditor: z.string(),
      last: z.string(),
    })
    .nullable(),
});

/** `button`: shorter on the buttons of a call (26/12/2026, request of the user); the whole name everywhere else. */
export const CALL_OUTCOMES: { code: CallOutcome; label: string; button?: string }[] = [
  { code: 'PROMISE_TO_PAY', label: 'Promesse de paiement', button: 'Promesse' },
  { code: 'PAYMENT_PLAN', label: 'Demande d’échéancier', button: 'Échéancier' },
  { code: 'CALLBACK', label: 'Rappel demandé' },
  { code: 'DISPUTE', label: 'Litige' },
  { code: 'ALREADY_PAID', label: 'Déjà payé' },
  { code: 'ABSENT', label: 'Absent' },
  { code: 'NO_ANSWER', label: 'Pas de réponse' },
  { code: 'WRONG_NUMBER', label: 'Mauvais numéro' },
];
export const qualification = z.object({
  outcome: callOutcome,
  tcxCode: z.string(),
  interlocutor: z.string(),
  notes: z.string(),
  promise: z.object({ amount: cents, date: z.iso.date(), method: z.enum(['TRANSFER', 'CHEQUE']), invoices: z.array(z.string()) }).nullable(),
  paymentReference: z.string().nullable(),
  months: z.number().int().nullable(),
  recall: z.string().nullable(),
  announced: z.boolean(),
  sendRecap: z.boolean(),
});
export type Qualification = z.infer<typeof qualification>;

export const FRENCH_PHONE = /^(\+33\s?|0)[1-9](\s?\d{2}){4}$/;
/**
 * A phone number as the firm writes it: « 06 12 34 56 78 » for a number of France, written « +33 6 12 34 56 78 »,
 * « 0033 6… », « 06.12.34.56.78 » or « +33 (0)6… »; « +32 2 123 45 67 » for a number abroad (libphonenumber-js, as the
 * API does for the e-mails). A number the numbering plan does not know is left as typed: the checks say what is wrong.
 */
export const formatPhone = (value: string) => {
  const number = parsePhoneNumberFromString(value.replace(/\(0\)/u, ''), 'FR');
  if (number?.isValid()) return number.countryCallingCode === '33' ? number.formatNational() : number.formatInternational();
  const digits = value.replace(/\s/g, '').replace(/^\+33/, '0');
  return /^0\d{9}$/.test(digits) ? digits.replace(/(\d{2})(?=\d)/g, '$1 ') : value;
};
/**
 * A number checked against the numbering plan of its country (libphonenumber-js, offline: nothing is sent anywhere),
 * written as {@link formatPhone} does, with its country code (« FR », « IE »…); null when no plan knows it.
 */
/** The ISO codes (« fr », « be »…) of the countries whose numbering plan is known: those a phone field offers. */
export const phoneCountries = (): string[] => getCountries().map((country) => country.toLowerCase());
/** « +33612345678 »: a valid number as stored, or null (11/12/2026). */
export function phoneE164(value: string): string | null {
  const number = parsePhoneNumberFromString(value.replace(/\(0\)/u, ''), 'FR');
  return number?.isValid() ? number.number : null;
}
export function checkedPhone(value: string): { formatted: string; country: string } | null {
  const number = parsePhoneNumberFromString(value.replace(/\(0\)/u, ''), 'FR');
  if (!number?.isValid()) return null;
  return { formatted: number.countryCallingCode === '33' ? number.formatNational() : number.formatInternational(), country: number.country ?? '' };
}
/** Returns an error message, or an empty string when the coordinate can be saved. */
export function checkCoordinate(kind: Coordinate['kind'], raw: string, existing: Coordinate[], selfId: string | null): string {
  const value = raw.trim();
  if (!value) return 'Saisissez une valeur.';
  const others = existing.filter((item) => item.id !== selfId);
  if (kind === 'PHONE') {
    if (!FRENCH_PHONE.test(value)) return 'Numéro français attendu, par exemple 06 12 34 56 78 ou +33 6 12 34 56 78.';
    const digits = value.replace(/\s/g, '').replace(/^\+33/, '0');
    return others.some((item) => item.value.replace(/\s/g, '') === digits) ? 'Ce numéro est déjà enregistré pour ce débiteur.' : '';
  }
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(value)) return 'Adresse e-mail invalide, par exemple nom@entreprise.fr.';
  return others.some((item) => item.value.toLowerCase() === value.toLowerCase()) ? 'Cette adresse est déjà enregistrée pour ce débiteur.' : '';
}

export const emailCategory = z.enum(['PAYMENT_PLAN', 'DISPUTE', 'PAYMENT', 'PROMISE', 'BOUNCE', 'OTHER']);
export const EMAIL_CATEGORIES: Record<z.infer<typeof emailCategory>, { label: string; tag: string }> = {
  PAYMENT_PLAN: { label: 'Demande d’échéancier', tag: 'Échéancier' },
  DISPUTE: { label: 'Litige', tag: 'Litige' },
  PAYMENT: { label: 'Paiement ou justificatif', tag: 'Paiement' },
  PROMISE: { label: 'Promesse de paiement', tag: 'Promesse' },
  BOUNCE: { label: 'E-mail non remis', tag: 'Rebond' },
  OTHER: { label: 'Autre', tag: 'Autre' },
};
export const emailThread = z.object({
  id: z.string(),
  source: z.enum(['EMAIL', 'DEBTOR_PORTAL']),
  verified: z.boolean(),
  category: emailCategory,
  recategorized: z.boolean(),
  unread: z.boolean(),
  from: z.string(),
  email: z.string(),
  caseId: z.string(),
  debtor: z.string(),
  creditor: z.string(),
  creditorId: z.string(),
  reference: z.string(),
  /** The SIREN of the debtor of the case, searched from the list; empty without a case or for an individual. */
  siren: z.string().optional(),
  /** The SIRET of the debtor, shown before the number of the case (`caseLabel`); null for a person. */
  siret: z.string().nullable().optional(),
  due: cents,
  time: z.string(),
  date: z.string(),
  subject: z.string(),
  body: z.string(),
  attachment: z.string().nullable(),
  archived: z.boolean(),
  canAct: z.boolean().optional(),
  replies: z.array(z.object({ id: z.string(), text: z.string(), status: z.enum(['SENT', 'FAILED']), when: z.string() })),
  /** The sorting of the last message received, proposed by the assistant (docs/ia.md): shown, never applied. */
  ai: z
    .object({
      summary: z.string(),
      facts: z.array(z.object({ k: z.string(), v: z.string() })),
      actions: z.array(z.string()),
      /** The last draft of an answer to this message, asked by a colleague. */
      draft: z.string().nullable(),
      /** The category shown is the one the assistant proposed: nobody has chosen it, nothing has recorded it. */
      categoryProposed: z.boolean().optional(),
      /** A draft may be asked now (`POST /emails/:id/ai-draft`): drafts switched on, a case acted on, none refused for this message. */
      draftable: z.boolean().optional(),
    })
    .nullable(),
});
export type EmailThread = z.infer<typeof emailThread>;
/**
 * The cases an e-mail without one may concern (30/12/2026), by what it says: found by plain comparison, never by the assistant.
 * Not linkable: its sender is a creditor, a colleague or a mail server.
 */
export const emailCaseMatches = z.object({
  linkable: z.boolean(),
  items: z.array(
    z.object({
      caseId: z.string(),
      debtor: z.string(),
      creditor: z.string(),
      reference: z.string(),
      siret: z.string().nullable(),
      invoices: z.array(z.string()),
      byReference: z.boolean(),
      bySiren: z.boolean(),
      byAddress: z.boolean(),
    }),
  ),
});
export type EmailCaseMatch = z.infer<typeof emailCaseMatches>['items'][number];
export const emailDraft = z.object({
  id: z.string(),
  to: z.string(),
  subject: z.string(),
  text: z.string(),
  caseId: z.string().nullable(),
  /** Case of the draft, as long as its author may still act on it. */
  recipient: z.object({ name: z.string(), reference: z.string(), siret: z.string().nullable().optional() }).nullable().optional(),
  /** Outside any case, the creditor whose contact was picked (07/12/2026). */
  creditor: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
  updated: z.string(),
});
export type EmailDraft = z.infer<typeof emailDraft>;
export const automaticEmail = z.object({
  id: z.string(),
  caseId: z.string(),
  debtor: z.string(),
  creditorId: z.string(),
  creditor: z.string(),
  subject: z.string(),
  when: z.string(),
  /** Delivered only once Resend says so; neither opening nor clicks are followed. */
  status: z.enum(['PENDING', 'SENT', 'DELIVERED', 'UNCERTAIN', 'FAILED']),
});
/** The colleagues a message may be forwarded to: those who may read its case (or all the team, for one without a case). */
export const forwardRecipients = z.object({ items: z.array(z.object({ id: z.string(), name: z.string(), address: z.string() })) });

/** « Actualiser » (23/12/2026): false when a reading was already asked within the last seconds. */
export const mailboxRefreshed = z.object({ queued: z.boolean() });

export const messageTemplate = z.object({
  id: z.string(),
  use: z.enum(['NEW', 'REPLY', 'BOTH']),
  audience: z.enum(['DEBTOR', 'CREDITOR']),
  name: z.string(),
  subject: z.string(),
  text: z.string(),
});
export type MessageTemplate = z.infer<typeof messageTemplate>;
export const mailboxData = z.object({
  drafts: z.array(emailDraft),
  automatic: z.array(automaticEmail),
  templates: z.array(messageTemplate),
  /** « Proposer un objet » may be asked: the assistant in service and « Objet des e-mails » on (22/12/2026). */
  subjectAi: z.boolean(),
  sender: z.object({
    name: z.string(),
    address: z.email(),
    roleLabel: z.string(),
    phone: z.string(),
    extension: z.string().nullable(),
    firmAddress: z.string(),
    website: z.string(),
    sentThisHour: z.number().int(),
    hourlyQuota: z.number().int(),
  }),
  /** Null while the mailbox has never been read. */
  syncedMinutesAgo: z.number().int().nullable(),
  /** The same, to the second: « Actualiser » waits until it changes (23/12/2026). */
  syncedAt: z.iso.datetime().nullable(),
  threads: z.array(emailThread),
  total: z.number().int(),
  folders: z.object({ inbox: z.number().int(), drafts: z.number().int(), automatic: z.number().int() }),
  stats: z.object({ unread: z.number().int(), todo: z.number().int(), delay: z.string(), automatic: z.number().int() }),
});

/** What the search of the page finds in the whole mailbox (26/12/2026): `more` when there are more than those given. */
export const mailboxFound = z.object({ threads: z.array(emailThread), automatic: z.array(automaticEmail), more: z.boolean() });
export const mailboxSearch = z.object({ query: z.string().trim().min(2).max(120) });

export const smsThread = z.object({
  id: z.string(),
  linked: z.boolean(),
  stopped: z.boolean(),
  caseId: z.string().nullable(),
  name: z.string(),
  contact: z.string(),
  phone: z.string(),
  creditor: z.string(),
  creditorId: z.string().nullable(),
  due: cents.nullable(),
  late: z.string(),
  status: z.enum(['OVERDUE', 'PROMISE', 'REMINDER', 'SETTLED']).nullable(),
  time: z.string(),
  unread: z.number().int(),
  canAct: z.boolean().optional(),
  /** The STOP of the number may be lifted by whoever asks: the manager, or the Director on a case of their own. */
  canLift: z.boolean().optional(),
  next: z.string(),
  messages: z.array(
    z.object({ id: z.string(), direction: z.enum(['IN', 'OUT']), text: z.string(), meta: z.string(), automatic: z.string().nullable(), failed: z.boolean() }),
  ),
  /**
   * The draft of an answer to the last SMS received, proposed by the assistant (question 376, docs/ia.md): shown, never
   * sent. Null when there is none and none may be asked.
   */
  ai: z
    .object({
      /** The last draft asked for this SMS, by a colleague. */
      draft: z.string().nullable(),
      /** A draft may be asked now (`POST /sms/:id/ai-draft`): drafts switched on, a case acted on, no STOP, none refused for this SMS. */
      draftable: z.boolean(),
    })
    .nullable()
    .optional(),
});
export type SmsThread = z.infer<typeof smsThread>;
/**
 * « Modèle » of a conversation (30/12/2026): the templates of SMS in service, filled with its case, without the mention
 * « STOP » the screen adds. None for a case with nothing to claim (paid, disputed): they all ask for something.
 */
export const smsTemplates = z.object({ items: z.array(z.object({ id: z.string(), name: z.string(), text: z.string() })) });
export const smsData = z.object({
  threads: z.array(smsThread),
  total: z.number().int(),
  /** « Ajouter le lien de l’espace paiement »: the address of the payment portal, as written in the SMS (`paiement.legarec.fr`). */
  portalLink: z.string(),
  stopNotice: z.string(),
  /**
   * Figures of the firm over the last 30 days, never for a claims officer: `answerRate`, the share (%) of the conversations
   * written to that answered after the first SMS sent to them in those 30 days.
   */
  stats: z.object({ sent: z.number().int(), delivered: z.number(), answerRate: z.number(), stops: z.number().int(), stopRate: z.number() }).nullable(),
});

/** Message of an employee: one valid address, and a real case or none. */
/**
 * Justified override of the contact cap (question 214), by the Collection manager or the Director on their cases: the
 * reason, 10 to 500 characters. Used only when the cap is reached; kept with what leaves, never in the audit log.
 */
export const capOverride = z
  .string()
  .trim()
  .min(10)
  .max(500)
  .regex(/^[^\p{Cc}]*$/u);
export const outgoingMessage = z.object({
  to: z.email({ error: 'Saisissez une adresse e-mail valide.' }).max(EMAIL_MAX, atMost(EMAIL_MAX)),
  subject: z.string().trim().min(1).max(150, atMost(150)),
  paragraphs: z
    .array(z.string().min(1).max(5000, atMost(5000)))
    .min(1)
    .max(100),
  caseId: z.string().min(1).max(ID_MAX).nullable(),
  statement: z.boolean().default(false),
  capOverride: capOverride.optional(),
  /** An invoice or a credit note of the firm, joined in PDF: outside any case, to a contact of its creditor (lot S, V3). */
  documentId: z.string().min(1).max(ID_MAX).nullable().default(null),
  /** Outside any case, the creditor whose contact was picked: the message is filed with it (07/12/2026). */
  creditorId: z.string().min(1).max(ID_MAX).nullable().default(null),
  /** The subject the assistant proposed for this message, and whether it was applied: its journal says what became of it. */
  subjectDraft: z.object({ id: z.string().min(1).max(ID_MAX), applied: z.boolean() }).optional(),
});
/** « Proposer un objet » (22/12/2026): the text typed for the debtor of a case one acts on. */
export const EMAIL_SUBJECT_TEXT_MAX = 5000;
export const emailSubjectAsk = z.object({
  caseId: z.string().min(1).max(ID_MAX),
  text: z
    .string()
    .trim()
    .min(20, { error: 'Écrivez d’abord le message : l’IA part de votre texte.' })
    .max(EMAIL_SUBJECT_TEXT_MAX, atMost(EMAIL_SUBJECT_TEXT_MAX)),
});
/** « Destinataire » of a new message: what is typed, in the body, never in the address (07/12/2026). */
export const recipientSearch = z.object({ query: z.string().trim().min(2).max(80) });
/** Known addresses the author may write to: the contacts of the cases they act on, and those of the creditors they read. */
export const recipientSuggestions = z.object({
  items: z.array(
    z.object({
      kind: z.enum(['DEBTOR', 'CREDITOR']),
      email: z.string(),
      /** The person, when the contact names one. */
      name: z.string().nullable(),
      /** The debtor of the case, or the creditor. */
      label: z.string(),
      caseId: z.string().nullable(),
      reference: z.string().nullable(),
      siret: z.string().nullable().optional(),
      creditorId: z.string(),
    }),
  ),
  /** Addresses found on cases the author reads without acting on them: counted, never given, so that the list says why it is empty. */
  withheld: z.number().int().nonnegative(),
});
/** Whom an invoice or a credit note may be sent to: the contacts of its creditor, the main one first. */
export const billingRecipients = z.object({
  number: z.string(),
  fileName: z.string(),
  contacts: z.array(z.object({ name: z.string(), email: z.string(), main: z.boolean() })),
});
export type BillingRecipients = z.infer<typeof billingRecipients>;

// ---------------------------------------------------------------- Payment link (lot T)

/** « Envoyer un lien de paiement » from the case or during a call: by e-mail or by SMS, to a contact of the case. */
export const paymentLinkChannel = z.enum(['EMAIL', 'SMS']);
export type PaymentLinkChannel = z.infer<typeof paymentLinkChannel>;
/** `recipient`: the address or the number shown in the confirmation, as recorded on the case. */
export const paymentLinkBody = z.object({
  channel: paymentLinkChannel,
  recipient: z.string().trim().min(1).max(EMAIL_MAX, atMost(EMAIL_MAX)),
  capOverride: capOverride.optional(),
});
/** What the debtor types on the portal: the SIREN of a company, the reference of the case of an individual. */
const identifierOf = (individual: boolean) => (individual ? 'la référence de votre dossier' : 'votre SIREN');
/**
 * The texts of the link (question 265): the portal, how to sign in, nothing else. Never the access code, never a personal
 * link, never an amount (the portal shows what is owed, as it stands). The SMS keeps to the GSM alphabet, in one message.
 */
/** The address of a portal as written in a text: `paiement.legarec.fr`, without its scheme. */
export const portalLabel = (url: string) => url.replace(/^https?:\/\//u, '').replace(/\/$/u, '');
export function paymentLinkTexts(facts: { reference: string; portalUrl: string; individual: boolean }): {
  sms: string;
  subject: string;
  paragraphs: string[];
} {
  const label = portalLabel(facts.portalUrl);
  return {
    sms: `Legarec : pour régler votre dossier ${facts.reference}, rendez-vous sur ${label} avec ${identifierOf(facts.individual)} et votre code de paiement.`,
    subject: `Dossier ${facts.reference} : votre lien de paiement`,
    paragraphs: [
      'Madame, Monsieur,',
      `Pour régler votre dossier n° ${facts.reference}, rendez-vous sur ${facts.portalUrl} et identifiez-vous avec ${identifierOf(facts.individual)} et votre code de paiement. Vous y trouverez le montant dû, nos coordonnées bancaires pour un virement et l’adresse d’envoi d’un chèque.`,
      'Votre code de paiement figure sur notre premier courrier ; il vous est aussi communiqué sur simple demande, par téléphone ou en répondant à ce message.',
    ],
  };
}
