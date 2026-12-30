import { z } from 'zod';
import { newApiKey, openCaseSearch } from './apiKeys';
import { changedReminderScenario, newReminderScenario, reminderScenarioVisibility } from './scenarios';
import { absenceForm, passwordForm, profileForm, supportTicket } from './account';
import { vaultEntryBody } from './personalVault';
import { loginRequest, newPassword, PASSWORD_MAX, signInIdentifier, staffLoginRequest, unlockBody, unlockCodeBody } from './auth';
import { callQualification } from './calls';
import {
  addedInvoices,
  addressConfirmation,
  caseCheck,
  caseNote,
  invoiceStateChange,
  caseHoldBody,
  disputeLiftBody,
  debtorCorrection,
  debtorDetails,
  gdprRequestKind,
  newCase,
  newPayment,
  paymentStatus,
  renewedCode,
} from './cases';
import { litigationOutcome, litigationStage, newReminder, planCancellationBody, planDiscardBody, planRevisionBody } from './collection';
import { creditNoteDraftBody, creditNoteIssue } from './creditNotes';
import { emailCheckBody, enrichmentFileBody } from './enrichment';
import {
  bankAcceptBody,
  bankConnectBody,
  bankDisconnectBody,
  bankFileBody,
  bankMatchBody,
  bankRejectBody,
  bankSyncBody,
  bankVersionBody,
  commissionIssue,
  commissionSwitchBody,
} from './accounting';
import { caseCommentBody, caseCommentChange, caseCommentDeletion } from './caseComments';
import { creditorFileBody } from './creditorFiles';
import { creditorRequestAsk, creditorRequestBody, creditorRequestCancel, portalRequestAnswer } from './creditorRequests';
import {
  callCampaignArchive,
  capOverride,
  coordinate,
  newCallCampaign,
  coordinateKind,
  coordinateSource,
  emailCategory,
  emailSubjectAsk,
  outgoingMessage,
  paymentLinkBody,
  recipientSearch,
  mailboxSearch,
} from './communication';
import { insolvencyLiftBody } from './insolvency';
import { insolvencyRestoreBody } from './bodacc';
import { letterImportAsk, letterImportDecision } from './letterImports';
import { emailImportAsk } from './emailImports';
import { debtorAccess, debtorIdentifier, debtorMessage, debtorRequest, limitedMessage, planAcceptance, planSignature, planSignatureCode } from './debtor';
import { PLACEHOLDER } from './format';
import { ADDABLE_TEMPLATE_KINDS } from './templates';
import { noteImportBody, notePreviewBody } from './noteImports';
import { depositAcceptance, depositRefusal } from './deposits';
import { batchTemplate, composeChannel, installmentReminderBody, letterTemplate, REMINDER_BATCH_MAX, sendingSettlementBody } from './documents';
import { bankAccountChange, bankAccountConfirmation, creditorChanges, mandateAmendment, newCreditor } from './creditors';
import { EMAIL_MAX, ID_MAX } from './limits';
import { AMOUNT_MAX, enteredAmount } from './money';
import { importColumns, importOpening, newClaim, partnerPreferences, portalStatementPdfBody, staffStatementBody } from './portal';
import { preferences } from './roles';
import { reportPdfRequest, reportTemplateAsk, reportTemplateBody } from './reportTemplates';
import { firmSignerBody, newMailbox, newSecret, newServiceAccount, redirectionTarget, renewedSecret, signatureImageBody } from './settings';
import {
  billingType,
  creditorReportDraft,
  creditorReportQuery,
  creditorReportSend,
  memberChanges,
  newMember,
  reportCommentDecision,
  reportPdfBody,
  scheduledReportBody,
  staffRole,
} from './steering';
import { cents } from './money';

/** Body of every request of the portals: the only definition, read by the API, the forms and the simulations. */

const id = z.string().min(1).max(ID_MAX);
const ids = z.array(id).min(1).max(500);
const line = (max: number) => z.string().trim().min(1).max(max);
const reason = z.string().trim().max(500).optional();
const day = z.iso.date();
/** A total of a batch: a billion euros, far above any. */
const TOTAL_MAX = 100_000_000_000;
/** The batch as it was shown: totals expected, creditors kept out with their reason (R7). */
export const remittanceValidation = z.object({
  until: day,
  /** Each transfer as it was shown: creditor, amount and account; any difference and nothing is validated. */
  expected: z.array(z.object({ creditorId: id, toPay: cents.min(0).max(TOTAL_MAX), accountId: id })).max(500),
  retained: z.array(z.object({ creditorId: id, reason: line(500) })).max(500),
});
export const remittancePaid = z.object({ paidOn: day, expectedTotal: cents.min(0).max(TOTAL_MAX) });

/** Six digits of an application, or a backup code: a wrong one is answered by the API, like any other. */
const oneTimeCode = z.string().trim().min(1).max(20);
/** Answer of the browser, checked by the API itself: only its size is bounded here. */
const webauthnAnswer = z.looseObject({}).refine((answer) => JSON.stringify(answer).length <= 20_000, { error: 'Réponse trop longue.' });

export const loginBody = loginRequest.extend({ remember: z.boolean().default(false) });
/** The espace: « Identifiant », prénom.nom or the e-mail address (19/12/2026). */
export const staffLoginBody = staffLoginRequest.extend({ remember: z.boolean().default(false) });
export const twoFactorBody = z.discriminatedUnion('method', [
  z.object({ method: z.literal('TOTP'), code: oneTimeCode }),
  z.object({ method: z.literal('BACKUP_CODE'), code: oneTimeCode }),
  z.object({ method: z.literal('WEBAUTHN'), response: webauthnAnswer }),
]);
export const proofBody = z.discriminatedUnion('method', [
  z.object({ method: z.literal('PASSWORD'), password: z.string().min(1).max(PASSWORD_MAX) }),
  z.object({ method: z.literal('TOTP'), code: oneTimeCode }),
  z.object({ method: z.literal('BACKUP_CODE'), code: oneTimeCode }),
  z.object({ method: z.literal('WEBAUTHN'), response: webauthnAnswer }),
]);
export const forgotPasswordBody = z.object({ email: z.email().max(EMAIL_MAX) });
/** The espace: the identifier or the address; the link always goes to the address of the account. */
export const staffForgotPasswordBody = z.object({ identifier: signInIdentifier });
export const passwordBody = z.object({ password: newPassword });
export const oneTimeCodeBody = z.object({ code: oneTimeCode });

export const searchBody = z.object({ query: z.string().trim().max(200) });
export const readBody = z.object({ ids: z.array(id).max(500) });
export const notificationsBody = z.object({ ids, unread: z.boolean() });
export const doneBody = z.object({ done: z.boolean() });
export const activeBody = z.object({ active: z.boolean() });
export const accountPreferencesBody = z
  .object({
    notifications: z.array(z.object({ id, label: z.string().max(200), detail: z.string().max(400), inApp: z.boolean(), email: z.boolean() })).max(50),
    dailySummary: z.boolean(),
    quietHours: z.boolean(),
  })
  .partial();

/** `caseId`: the case found by `POST /calls/incoming`, when the extension told the call rather than the API of 3CX (26/12/2026). */
export const incomingCallBody = z.object({ answered: z.boolean(), caseId: id.optional() });
/** The number that rings on the extension, as 3CX writes it: « +33612345678 », « 0612345678 ». */
export const ringingBody = z.object({ phone: z.string().regex(/^\+?\d{6,20}$/u) });
export const aiDecisionBody = z.object({ decision: z.enum(['ACCEPTED', 'IGNORED']) });
export const newCoordinateBody = z.object({
  kind: coordinateKind,
  label: line(40),
  value: line(254),
  primary: z.boolean(),
  replaces: id.nullable(),
  source: coordinateSource,
});
export const coordinateBody = coordinate.pick({ status: true, primary: true }).partial();

export const casesBody = z.object({ ids });
/** The cases of a grouped reminder, before the confirmation. */
export const remindersPreviewBody = z.object({ ids: z.array(id).min(1).max(REMINDER_BATCH_MAX) });
/** A grouped reminder as it was confirmed: for each case, the template that was shown. Another one never leaves. */
export const groupedRemindersBody = z.object({
  items: z
    .array(z.object({ id, template: batchTemplate }))
    .min(1)
    .max(REMINDER_BATCH_MAX),
});
/** `consentReceived`: the written agreement of the creditor is in hand, for the cases whose mandate asks for one. */
export const litigationBody = z.object({ ids, reason: line(500), consentReceived: z.boolean() });
const litigationVersion = z.number().int().min(1).max(1_000_000);
/** Court and partner, typed freely; empty clears them. */
export const litigationFileBody = z.object({ court: z.string().trim().max(200), partnerName: z.string().trim().max(200), version: litigationVersion });
/** The next stage, or closed; closing says what it expects for the case (settled or lost), refused if it changed (409). */
export const litigationStageBody = z
  .object({ stage: litigationStage, expectedOutcome: litigationOutcome.optional(), version: litigationVersion })
  .refine((body) => body.stage !== 'CLOSED' || body.expectedOutcome !== undefined, { path: ['expectedOutcome'] });
export const litigationConsentBody = z.object({ version: litigationVersion });
export const assignBody = z.object({ ids, officerId: id });
export const portalMessageBody = z.object({ text: line(5000) });
/** `version`: that of the payment shown; changed since, it is refused (409). */
export const paymentStatusBody = z.object({
  status: paymentStatus.extract(['CASHED', 'BOUNCED', 'RECONCILED']),
  reason,
  version: z.number().int().min(1).max(1_000_000),
});
/**
 * A reminder from a case. By e-mail: the validated reminder of the level chosen, to an e-mail address of the case (`recipient`).
 * By registered letter: the text typed, to the postal address of the case.
 */
export const reminderChannel = z.enum(['EMAIL', 'REGISTERED_LETTER', 'SMS']);
export type ReminderChannel = z.infer<typeof reminderChannel>;
export const reminderTemplate = letterTemplate.extract(['FRIENDLY', 'FIRM', 'FORMAL_NOTICE']);
/** `message`: for the channels that take a typed text; an e-mail leaves with the validated text of its template, and takes none. */
export const caseReminderBody = z.object({
  channel: reminderChannel,
  template: reminderTemplate,
  recipient: line(300),
  message: line(10_000).optional(),
  /**
   * Justified override of the contact cap (question 214), by the Collection manager or the Director on their cases: the
   * reason, 10 to 500 characters. Used only when the cap is reached; kept on the sending, never in the audit log.
   */
  capOverride: capOverride.optional(),
});
export const gdprRequestBody = z.object({ caseId: id, kind: gdprRequestKind, origin: line(200) });
export const gdprAnswerBody = z.object({ status: z.enum(['OPEN', 'ANSWERED', 'REFUSED']), reason });
/** As many cases as were shown (`GET …/erasure`): any difference and nothing is erased (409). */
export const gdprErasureBody = z.object({ expectedCases: z.number().int().min(0).max(1000), expectedDigest: z.string().regex(/^[0-9a-f]{64}$/u) });

/** Moved, marked done, or changed with « Modifier » (channel and object too, 19/12/2026). */
export const reminderBody = z
  .object({ date: z.iso.date(), time: newReminder.shape.time, done: z.boolean(), type: newReminder.shape.type, title: newReminder.shape.title })
  .partial();
/** A file sent as the whole body (`POST /documents/import`), up to 15 Mo: its real type is checked by the API. */
export const FILE_MAX_BYTES = 15 * 1024 * 1024;
export const fileBody = z.custom<Uint8Array>((value) => value instanceof Uint8Array && value.byteLength > 0 && value.byteLength <= FILE_MAX_BYTES, {
  error: 'Ce fichier est vide ou dépasse 15 Mo.',
});
/**
 * An event signed by a provider (`POST /hooks/resend`): the bytes as they came, 64 Ko at most (an event of Resend weighs
 * about one). Anything else is an empty body, whose signature is then refused as any other.
 */
export const HOOK_MAX_BYTES = 64 * 1024;
export const signedBody = z.unknown().transform((value) => (value instanceof Uint8Array && value.byteLength <= HOOK_MAX_BYTES ? value : new Uint8Array()));
/** Bodies of the routes the providers call: no portal ever sends them. */
export const HOOK_BODIES = {
  'POST /hooks/resend': signedBody,
  'POST /hooks/mysendingbox': signedBody,
  'POST /hooks/smspartner/:token': signedBody,
} as const;
/** `expected`: the balance shown in the confirmation; the API refuses the plan if it changed since. */
export const paymentPlanBody = z.object({
  caseId: id,
  months: z.number().int().min(1).max(60),
  method: z.enum(['TRANSFER', 'CHEQUE']),
  expected: z.number().int().min(0).max(AMOUNT_MAX),
});
export const planDecisionBody = z.object({ decision: z.enum(['APPROVED', 'REFUSED']), reason, version: z.number().int().min(1).max(1_000_000) });
/** Rate of a semester, in basis points (2,15 % = 215). */
export const interestRateBody = z.object({
  kind: z.enum(['ECB', 'LEGAL_INDIVIDUAL']),
  validFrom: z.iso.date().regex(/^\d{4}-(?:01|07)-01$/u, { error: 'Choisissez le début d’un semestre.' }),
  rateBp: z.number().int().min(0).max(5000, { error: 'Ce taux dépasse 50 %.' }),
  /** The rate shown for this semester, null if none: changed since, it is refused (409). */
  expected: z.number().int().min(0).max(5000).nullable(),
});

/** A rate removed, from the value the screen showed: changed since, it is refused (409). */
export const interestRateRemoval = interestRateBody.pick({ kind: true, validFrom: true }).extend({ expected: z.number().int().min(0).max(5000) });

export const composeBody = z.object({
  template: letterTemplate,
  caseIds: z.array(id).min(1).max(1).nullable(),
  filters: z.object({ creditor: z.string().max(64), age: z.string().max(20) }).nullable(),
  /** Number of letters confirmed: the API refuses the batch if its own count differs. */
  expected: z.number().int().min(0).max(100_000),
  channel: composeChannel,
  delay: z.number().int().min(0).max(90),
  /** Sent by the applications installed before 24/12/2026, read by nobody. */
  months: z.number().int().min(1).max(60).optional(),
  /** Read by nobody: the letter is its published template (26/12/2026). Sent for the servers that still ask for it. */
  options: z.object({ table: z.boolean(), pay: z.boolean(), indemnity: z.boolean() }).optional(),
});
export const letterDraftBody = z.object({ template: letterTemplate, caseId: id });
export const letterPreviewBody = z.object({
  template: letterTemplate,
  caseId: id,
  channel: composeChannel,
  delay: z.number().int().min(0).max(90),
  /** The values of the case, marked in the page. */
  highlight: z.boolean(),
});
/** The e-mail of a reminder as this debtor would receive it: to that address of the case, or to its main one. */
export const reminderEmailBody = z.object({ template: reminderTemplate, caseId: id, recipient: line(300).optional() });
/** By name, creditor, reference or invoice, in the body as every search; or the one case, by its identifier. */
export const letterRecipientSearch = z.union([z.object({ caseId: id }), z.object({ query: z.string().trim().min(2).max(100) })]);

export const emailDraftBody = z.object({
  id: id.optional(),
  to: z.string().trim().max(254),
  subject: z.string().trim().max(150),
  text: z.string().max(20_000),
  caseId: id.nullable(),
  /** Outside any case, the creditor whose contact was picked: the message will be filed with it (07/12/2026). */
  creditorId: id.nullable().optional(),
});
export const archiveBody = z.object({ archived: z.boolean() });
export const emailCategoryBody = z.object({ category: emailCategory });
export const emailReplyBody = z.object({
  text: line(20_000),
  statement: z.boolean().default(false),
  capOverride: capOverride.optional(),
  /** The answer starts from the draft of the assistant: kept in its journal as accepted, or modified when the text differs. */
  aiDraft: z.boolean().optional(),
});
/**
 * Forwarded to a colleague who may read the case of the message (`to`), or to an address outside the firm (`address`,
 * question 291, 07/12/2026): one of the two, never both; with a note of the author's if they wish.
 */
export const emailForwardBody = z
  .object({ to: id.optional(), address: z.email().max(EMAIL_MAX).optional(), note: z.string().trim().max(2000).optional() })
  .refine((body) => (body.to === undefined) !== (body.address === undefined), { error: 'Choisissez un collègue ou saisissez une adresse.', path: ['to'] });
/** A value left between brackets (`[DATE]` of a quick answer) never leaves for a debtor. */
export const smsBody = z.object({
  text: line(1600).refine((text) => !PLACEHOLDER.test(text), { error: 'Remplacez les valeurs entre crochets avant l’envoi.' }),
  capOverride: capOverride.optional(),
  /** The SMS starts from the draft of the assistant: kept in its journal as accepted, or modified when the text differs. */
  aiDraft: z.boolean().optional(),
});
export const linkBody = z.object({ caseId: id });
/** An e-mail linked to a case by hand; `addContact`: its sender joins the contacts of the debtor. */
export const emailLinkBody = linkBody.extend({ addContact: z.boolean() });
/** Lifting a STOP: only once the debtor asked again for SMS, which the colleague confirms. */
export const smsStopLiftBody = z.object({ debtorAsked: z.literal(true) });

/** A quote to someone who is not a creditor yet (question 299): typed on the quote, kept with it. */
export const billingProspect = z.object({
  name: line(200),
  address: z.string().trim().max(300),
  siren: z
    .string()
    .regex(/^\d{9}$/u)
    .nullable(),
  signer: z.string().trim().max(200),
});
/** Three decimals at most, as the base keeps and the document prints them: the line then falls right. */
const quantity = z
  .number()
  .min(0)
  .max(1_000_000)
  .refine((value) => Number(value.toFixed(3)) === value, { error: 'Trois décimales au plus.' });
export const billingBody = z.object({
  type: billingType,
  templateId: id,
  /** The creditor billed; null for a quote to a prospect. */
  clientId: id.nullable(),
  prospect: billingProspect.optional(),
  lines: z.array(z.object({ label: line(200), quantity, unitPrice: enteredAmount.min(-AMOUNT_MAX) })).max(100),
  terms: z.array(z.object({ id, label: z.string().max(200), value: z.string().max(2000) })).max(50),
  draft: z.boolean(),
  /** The draft saved before, replaced by this one or by the invoice issued. */
  draftId: id.nullable().optional(),
  /** Total with tax as confirmed: anything else and nothing is issued (409 CHANGED). */
  expectedGross: cents.min(0).max(AMOUNT_MAX).optional(),
});
/** The number a document would take, as the screen shows it: provisional, drawn at the issuance only. */
const provisionalNumber = z
  .string()
  .regex(/^(?:FA|DE|CT|AV)-\d{4}-\d{4,9}$/u)
  .optional();
/** What is being typed, for its preview (27/12/2026): as `billingBody`, but a line or the prospect may still be empty. */
export const billingPreviewBody = billingBody.pick({ type: true, templateId: true, clientId: true, terms: true }).extend({
  prospect: billingProspect.extend({ name: z.string().trim().max(200) }).optional(),
  lines: z.array(z.object({ label: z.string().trim().max(200), quantity, unitPrice: enteredAmount.min(-AMOUNT_MAX) })).max(100),
  number: provisionalNumber,
});
export const creditNotePreviewBody = creditNoteDraftBody.extend({ number: provisionalNumber });
/** The answer of the client to a quote or a contract, noted by hand once (question 299): with its day. */
export const commercialDecision = z.object({
  decision: z.enum(['ACCEPTED', 'REFUSED', 'SIGNED']),
  decidedOn: z.iso.date(),
});
/** « Marquer réglée » (question 298): the day, the way, and what was due as shown. */
export const invoiceSettlement = z.object({
  paidOn: z.iso.date(),
  method: z.enum(['CHEQUE', 'TRANSFER']),
  expectedLeft: cents.min(1).max(AMOUNT_MAX),
});

export const memberRoleBody = z.object({ role: staffRole });
/** « Changer mon rôle » (17/12/2026): a Director becomes manager, claims officer or Developer; never Director nor creditor. */
export const OWN_ROLES = ['COLLECTION_MANAGER', 'CLAIMS_OFFICER', 'DEVELOPER'] as const;
export const ownRoleBody = z.object({ role: z.enum(OWN_ROLES) });
/** With the number of cases announced by the confirmation: refused when it has changed since. */
export const disableMemberBody = z.object({ reason: line(500), cases: z.number().int().min(0).max(1_000_000) });
/** `erase`: what the confirmation said, deleted for good (never used) or disabled then anonymized; `cases`: given back. */
export const removeMemberBody = z.object({ cases: z.number().int().min(0).max(1_000_000), erase: z.boolean() });
export const extensionBody = z.object({
  extension: z
    .string()
    .regex(/^\d{2,6}$/u)
    .nullable(),
});
/** Only the fields that changed; each one is checked against its own definition. */
export const settingsBody = z
  .record(z.string().max(64), z.union([z.string().max(500), z.boolean()]))
  .refine((values) => Object.keys(values).length <= 100, { error: 'Cent réglages au plus.' });
export const mailboxBody = newMailbox.and(z.object({ requestId: id.optional() }));
export const redirectionBody = z.object({ to: redirectionTarget });
/** The whole address, typed again in the confirmation: what is removed is what was read. */
export const removeMailboxBody = z.object({ address: z.string().trim().toLowerCase().max(EMAIL_MAX) });
export const autoReplyBody = z.object({ text: line(2000), until: z.iso.date().nullable() });

/** Beyond the size of a template the API answers 413; beyond this, nothing is read. */
export const templateCreateBody = z.object({
  name: z.string().trim().min(2).max(80),
  kind: z.enum(ADDABLE_TEMPLATE_KINDS),
});
export const templateImportBody = z.object({ source: z.string().max(1_000_000), fileName: z.string().max(200) });
/** The example of the preview a PDF is written with (`TEMPLATE_SAMPLES`): never a real case. */
export const templatePreviewBody = z.object({ sample: z.string().min(1).max(20) });
/**
 * The zones of a template of Paramètres › Modèles (15/12/2026): written in the editor of the espace (`zones`), or a `.txt`
 * file of sections (`source`, read by `readTemplateFile`), never both; beyond the size of a template, 413.
 */
const zonesBody = z
  .record(z.string().min(1).max(40), z.string().max(100_000))
  .refine((zones) => Object.keys(zones).length <= 20, { message: 'Trop de parties' });
export const templateZonesImportBody = z
  .object({ fileName: z.string().max(200), zones: zonesBody.optional(), source: z.string().max(1_000_000).optional() })
  .refine((body) => (body.zones === undefined) !== (body.source === undefined), { message: 'Les parties ou le fichier' });
export const templateZonesDraftBody = z.object({ zones: zonesBody, sample: z.string().min(1).max(20), highlight: z.boolean() });
export const transactionalEmailDraftBody = z.object({ source: z.string().max(1_000_000) });
export const templateRestoreBody = z.object({ version: z.number().int().positive().max(100_000).optional() });
export const templateSubmitBody = z.object({ acknowledged: z.boolean() });
export const templateReviewBody = z.object({ approved: z.boolean(), reason });

export const partnerDecisionBody = z.object({ accepted: z.boolean(), reason });
export const claimBody = newClaim.and(z.object({ attachments: z.array(id).max(20) }));

/** Paths as the simulations write them; the API adds the prefix of the portal. */
export const REQUEST_BODIES = {
  /** With an API key (26/12/2026). */
  open: { 'POST /cases/search': openCaseSearch },
  staff: {
    'POST /auth/login': staffLoginBody,
    'POST /auth/two-factor': twoFactorBody,
    'POST /auth/forgot-password': staffForgotPasswordBody,
    'POST /auth/reset/:token': passwordBody,
    'POST /auth/invitation/:token/password': passwordBody,
    'POST /auth/invitation/:token/totp': oneTimeCodeBody,
    'POST /auth/setup/totp/verify': oneTimeCodeBody,
    'POST /auth/proof': proofBody,
    'POST /auth/unlock': unlockBody,
    // The menu and the display may be left out: a page loaded before they were remembered keeps saving the rest.
    'PUT /auth/preferences': preferences.omit({ displayChosen: true }).partial({ display: true, menuCollapsed: true, menuClosedGroups: true }),
    'POST /notifications/read': readBody,
    'PUT /notifications': notificationsBody,
    'POST /search': searchBody,
    'PUT /dashboard/priorities/:id': doneBody,
    'PUT /account/profile': profileForm,
    'PUT /account/absence': absenceForm,
    'PUT /account/password': passwordForm,
    'PUT /account/unlock-code': unlockCodeBody,
    'PUT /account/role': ownRoleBody,
    'POST /account/vault': vaultEntryBody,
    'PUT /account/vault/:id': vaultEntryBody,
    'PUT /account/notifications': accountPreferencesBody,
    'POST /account/two-factor/totp/verify': oneTimeCodeBody,
    'POST /account/two-factor/webauthn/verify': webauthnAnswer,
    'PUT /delegations/:holder/:kind': activeBody,
    'POST /support-tickets': supportTicket,
    'PUT /calls/incoming': incomingCallBody,
    'POST /calls/incoming': ringingBody,
    'POST /calls/:id/qualification': callQualification,
    'POST /calls/:id/ai-decision': aiDecisionBody,
    // Campaigns of calls (question 242): created and archived by the Director and the Responsable du recouvrement.
    'POST /calls/campaigns': newCallCampaign,
    'PUT /calls/campaigns/:id': callCampaignArchive,
    'POST /creditors': newCreditor,
    'PUT /creditors/:id': creditorChanges,
    'POST /creditors/:id/amendments': mandateAmendment,
    // The signed mandate agreement (question 198): a PDF, its real type checked by the API.
    'POST /creditors/:id/agreement': fileBody,
    // « Signature des courriers » (questions 308 and 378): the Directeur signataire, and one's own image (PNG or JPEG).
    'PUT /firm-signature/signer': firmSignerBody,
    'POST /firm-signature/image': signatureImageBody,
    'POST /creditors/:id/bank-accounts': bankAccountChange,
    'POST /creditors/:id/bank-accounts/:accountId/confirm': bankAccountConfirmation,
    'POST /cases': newCase,
    'POST /cases/check': caseCheck,
    'POST /cases/:id/invoices': addedInvoices,
    'POST /cases/:id/access-code/regenerate': renewedCode,
    'PUT /cases/:id/debtor': debtorCorrection,
    'PUT /cases/:id/debtor-details': debtorDetails,
    // « Confirmer l'adresse » after a letter came back (lot 7): the letter shown, refused (409) once another one is to check.
    'POST /cases/:id/address/confirm': addressConfirmation,
    'POST /cases/:id/notes': caseNote,
    // « Commentaires » (17/12/2026): internal, on the debtor or one invoice; changed and deleted by their author alone.
    'POST /cases/:id/comments': caseCommentBody,
    'PUT /cases/:id/comments/:commentId': caseCommentChange,
    'PUT /cases/:id/comments/:commentId/deleted': caseCommentDeletion,
    // « Dossier remis au créancier » (question 485): the internal comments chosen one by one, none by default.
    'POST /cases/:id/creditor-files': creditorFileBody,
    // The status of an invoice (17/12/2026), from a case one acts on.
    'PUT /cases/:id/invoices/:invoiceId/state': invoiceStateChange,
    'POST /deposits/:id/accept': depositAcceptance,
    'POST /deposits/:id/refuse': depositRefusal,
    'POST /imports/creditors/:id': fileBody,
    'POST /imports/:id/confirm': importOpening,
    'POST /imports/:id/columns': importColumns,
    'POST /imports/ai-columns/:id/decision': aiDecisionBody,
    'POST /cases/:id/coordinates': newCoordinateBody,
    'PUT /cases/:id/coordinates/:coordinateId': coordinateBody,
    'POST /cases/search': searchBody,
    'POST /documents/search': searchBody,
    // « Rattacher à un dossier »: the cases where it may go, by name, number or reference (never in the URL), then the one chosen.
    'POST /documents/:id/cases': searchBody,
    'POST /documents/:id/attach': linkBody,
    'POST /cases/export': searchBody,
    // « Échanges » of Débiteurs (10/12/2026): sought by debtor, reference, number of La Poste or address, never in the URL.
    'POST /cases/exchanges': searchBody,
    'POST /cases/exchanges/export': searchBody,
    'POST /cases/reminders': groupedRemindersBody,
    'POST /cases/reminders/preview': remindersPreviewBody,
    'POST /cases/litigation': litigationBody,
    'PUT /litigation/:id': litigationFileBody,
    'POST /litigation/:id/stage': litigationStageBody,
    'POST /litigation/:id/consent': litigationConsentBody,
    'POST /cases/assign': assignBody,
    'POST /cases/notes/preview': notePreviewBody,
    'POST /cases/notes/import': noteImportBody,
    'POST /cases/:id/portal-messages': portalMessageBody,
    'POST /cases/:id/creditor-requests': creditorRequestBody,
    'POST /cases/:id/creditor-requests/ai-draft': creditorRequestAsk,
    'POST /cases/:id/dispute/lift': disputeLiftBody,
    'POST /cases/:id/hold': caseHoldBody,
    'PUT /cases/:id/creditor-requests/:requestId/cancel': creditorRequestCancel,
    'POST /cases/:id/payment-links': paymentLinkBody,
    // « Lever la suspension » of a collective procedure (watch of the BODACC, 07/12/2026).
    'POST /cases/:id/insolvency-lift': insolvencyLiftBody,
    // « Annuler » after « Lever la suspension » (17/12/2026): the notices lifted, as the toast knows them.
    'POST /cases/:id/insolvency-restore': insolvencyRestoreBody,
    'POST /documents/import': fileBody,
    'POST /cases/:id/payments': newPayment,
    'PUT /cases/:id/payments/:paymentId': paymentStatusBody,
    'POST /cases/:id/reminders': caseReminderBody,
    'POST /gdpr/requests': gdprRequestBody,
    'PUT /gdpr/requests/:id': gdprAnswerBody,
    'POST /gdpr/requests/:id/erasure': gdprErasureBody,
    'POST /reminders': newReminder,
    'PUT /reminders/:id': reminderBody,
    'POST /payment-plans': paymentPlanBody,
    'PUT /payment-plans/requests/:id': planDecisionBody,
    'POST /payment-plans/:id/reminder': installmentReminderBody,
    // « Annuler le plan » and « Modifier le plan » of a plan still open (17/12/2026).
    'POST /payment-plans/export': searchBody,
    'POST /payment-plans/:id/cancellation': planCancellationBody,
    'POST /payment-plans/:id/revision': planRevisionBody,
    'POST /payment-plans/:id/deletion': planDiscardBody,
    'PUT /sendings/:id/settlement': sendingSettlementBody,
    // « Importer depuis MySendingBox » of Suivi des courriers (13/12/2026): from which day; then each letter matched or ignored.
    'POST /letters/imports': letterImportAsk,
    'PUT /letters/imports/:id': letterImportDecision,
    'POST /emails/imports': emailImportAsk,
    'PUT /interest-rates': interestRateBody,
    'POST /interest-rates/removal': interestRateRemoval,
    'POST /documents/compose': composeBody,
    'POST /documents/compose/draft': letterDraftBody,
    'POST /documents/compose/preview': letterPreviewBody,
    'POST /documents/compose/email': reminderEmailBody,
    'POST /documents/compose/recipients': letterRecipientSearch,
    'POST /emails/messages': outgoingMessage,
    'POST /emails/recipients': recipientSearch,
    'POST /emails/search': mailboxSearch,
    'POST /emails/ai-subject': emailSubjectAsk,
    'POST /emails/drafts': emailDraftBody,
    'PUT /emails/:id/archive': archiveBody,
    'PUT /emails/:id/category': emailCategoryBody,
    'POST /emails/:id/link': emailLinkBody,
    'POST /emails/:id/replies': emailReplyBody,
    'POST /emails/:id/forward': emailForwardBody,
    'POST /sms/:id/messages': smsBody,
    'POST /sms/:id/link': linkBody,
    'POST /sms/:id/stop-lift': smsStopLiftBody,
    'POST /billing': billingBody,
    'POST /billing/preview': billingPreviewBody,
    'POST /billing/:id/settlement': invoiceSettlement,
    'POST /billing/:id/decision': commercialDecision,
    'POST /remittances': remittanceValidation,
    'POST /remittances/:id/paid': remittancePaid,
    // Comptabilité (17/12/2026).
    'POST /accounting/commissions/:id/issue': commissionIssue,
    'PUT /accounting/switch': commissionSwitchBody,
    'POST /accounting/bank/connection': bankConnectBody,
    'POST /accounting/bank/disconnection': bankDisconnectBody,
    'POST /accounting/bank/imports': bankFileBody,
    'POST /accounting/bank/transactions/:id/match': bankMatchBody,
    'POST /accounting/bank/transactions/:id/undo': bankVersionBody,
    'POST /accounting/bank/transactions/:id/out-of-scope': bankVersionBody,
    'POST /accounting/bank/transactions/:id/restore': bankVersionBody,
    // Enrichissement (19/12/2026).
    'POST /enrichment/jobs': enrichmentFileBody,
    'POST /email-check': emailCheckBody,
    'POST /accounting/bank/transactions/:id/proposals/accept': bankAcceptBody,
    'POST /accounting/bank/transactions/:id/proposals/reject': bankRejectBody,
    'POST /accounting/bank/sync': bankSyncBody,
    'POST /credit-notes': creditNoteIssue,
    'POST /credit-notes/preview': creditNotePreviewBody,
    'POST /remittances/statements': staffStatementBody,
    'POST /credit-notes/drafts': creditNoteDraftBody,
    'PUT /credit-notes/drafts/:id': creditNoteDraftBody,
    'PUT /reports/scheduled/:id': activeBody,
    'POST /reports/scheduled': scheduledReportBody,
    'POST /reports/pdf': reportPdfRequest,
    'POST /reports/ai-comment': reportPdfBody,
    'PUT /reports/ai-comment/:id': reportCommentDecision,
    'PUT /creditor-reports': creditorReportDraft,
    'POST /creditor-reports/ai': creditorReportQuery,
    'PUT /creditor-reports/ai/:id': reportCommentDecision,
    'POST /creditor-reports/send': creditorReportSend,
    'PUT /reports/scheduled/:id/settings': scheduledReportBody,
    // Templates of the reports (17/12/2026): written by hand, or proposed by the assistant from one sentence.
    'POST /report-templates': reportTemplateBody,
    'PUT /report-templates/:id': reportTemplateBody,
    'POST /report-templates/ai': reportTemplateAsk,
    'PUT /report-templates/ai/:id': reportCommentDecision,
    'POST /members': newMember,
    'PUT /members/:id': memberChanges,
    'PUT /members/:id/role': memberRoleBody,
    'POST /members/:id/disable': disableMemberBody,
    'POST /members/:id/erase': removeMemberBody,
    'PUT /members/:id/extension': extensionBody,
    'PUT /settings/:scope/:id': settingsBody,
    'POST /secrets': newSecret,
    'POST /secrets/:id/rotate': renewedSecret,
    'POST /service-accounts': newServiceAccount,
    'POST /api-keys': newApiKey,
    'POST /mailboxes': mailboxBody,
    'POST /mailboxes/:id/redirections': redirectionBody,
    'PUT /mailboxes/:id/redirections/:redirectionId': redirectionBody,
    'PUT /mailboxes/:id/auto-reply': autoReplyBody,
    'POST /mailboxes/:id/remove': removeMailboxBody,
    'POST /templates': templateCreateBody,
    'POST /reminder-scenarios': newReminderScenario,
    'PUT /reminder-scenarios/:id': changedReminderScenario,
    'PUT /reminder-scenarios/:id/visibility': reminderScenarioVisibility,
    'POST /templates/:id/import': templateZonesImportBody,
    'POST /templates/:id/restore': templateRestoreBody,
    'POST /templates/:id/preview': templatePreviewBody,
    'POST /templates/:id/draft': templateZonesDraftBody,
    'POST /templates/:id/submit': templateSubmitBody,
    'POST /templates/:id/review': templateReviewBody,
    // « E-mails transactionnels » changed by the firm (lot H3): the same bodies as a template.
    'POST /transactional-emails/:id/import': templateImportBody,
    'POST /transactional-emails/:id/draft': transactionalEmailDraftBody,
    'POST /transactional-emails/:id/restore': templateRestoreBody,
    'POST /transactional-emails/:id/submit': templateSubmitBody,
    'POST /transactional-emails/:id/review': templateReviewBody,
  },
  partner: {
    'POST /auth/login': loginBody,
    'POST /auth/two-factor': twoFactorBody,
    'POST /auth/forgot-password': forgotPasswordBody,
    'POST /auth/reset/:token': passwordBody,
    'POST /auth/invitation/:token/password': passwordBody,
    'POST /auth/invitation/:token/totp': oneTimeCodeBody,
    'POST /auth/setup/totp/verify': oneTimeCodeBody,
    'PUT /auth/preferences': partnerPreferences,
    'POST /portal/plans/:id/decision': partnerDecisionBody,
    'POST /portal/statement/pdf': portalStatementPdfBody,
    'POST /portal/claims': claimBody,
    'POST /portal/email-check': emailCheckBody,
    'POST /portal/requests/:id/answer': portalRequestAnswer,
    'POST /portal/attachments': fileBody,
    'POST /portal/imports': fileBody,
  },
  debtor: {
    'POST /debtor/access': debtorAccess,
    'POST /debtor/code-by-sms': debtorIdentifier,
    'POST /debtor/limited/messages': limitedMessage,
    'POST /debtor/limited/email-check': emailCheckBody,
    'POST /debtor/cases/:id/messages': debtorMessage,
    'POST /debtor/cases/:id/requests': debtorRequest,
    'POST /debtor/cases/:id/plan/acceptance': planAcceptance,
    'POST /debtor/cases/:id/plan/signature-code': planSignatureCode,
    'POST /debtor/cases/:id/plan/signature': planSignature,
    'POST /debtor/attachments': fileBody,
  },
} as const satisfies Record<string, Record<string, z.ZodType>>;

/** Schema of a request, found by its method and its real path. Null when that route takes no body. */
export function requestBody(portal: keyof typeof REQUEST_BODIES, method: string, path: string): z.ZodType | null {
  const parts = path.split('/').filter(Boolean);
  const entries = Object.entries(REQUEST_BODIES[portal] as Record<string, z.ZodType>).filter(([key]) => {
    const [verb, model = ''] = key.split(' ');
    const expected = model.split('/').filter(Boolean);
    return verb === method && expected.length === parts.length && expected.every((part, index) => part.startsWith(':') || part === parts[index]);
  });
  // `/cases/reminders` before `/cases/:id`: the most precise path wins.
  entries.sort(([left], [right]) => left.split(':').length - right.split(':').length);
  return entries[0]?.[1] ?? null;
}

/** Whether the API would accept this JSON body: the simulations refuse what it would refuse. */
export function acceptsBody(portal: keyof typeof REQUEST_BODIES, method: string, path: string, json: string): boolean {
  const schema = requestBody(portal, method, path);
  if (!schema) return json === '' || json === '{}';
  try {
    return schema.safeParse(json === '' ? undefined : JSON.parse(json)).success;
  } catch {
    return false;
  }
}
