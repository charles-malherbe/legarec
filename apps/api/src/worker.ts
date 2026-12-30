import 'reflect-metadata';
import { fileURLToPath } from 'node:url';
import { emailConfigOf } from './emails/config';
import { EmailsService } from './emails/emails.service';
import { EmailRenderer } from './emails/renderer';
import { ResendClient } from './emails/resend';
import { environmentOf } from './emails/resend-webhook';
import { SimulatedTransport } from './emails/transport';
import { accountMail } from './modules/auth/account-mail';
import { accountJobs, queueDirectorAlerts } from './modules/auth/auth.jobs';
import { pushNotices, type PushParts } from './modules/push/push.jobs';
import { FcmGateway } from './push/fcm';
import { AuthKeys } from './modules/auth/keys';
import { accessCodeJobs, reseal } from './modules/debtor-access/access-codes.jobs';
import { SettingValues } from './modules/settings/values';
import { LiveServices, readServices } from './modules/settings/services';
import { aiJobs, sweepCaseEvents } from './ai/ai.jobs';
import { callAiJobs } from './ai/call.jobs';
import { smsAiJobs } from './ai/sms.jobs';
import { emailAiJobs, sweepIncomingEmails } from './ai/email.jobs';
import { importColumnsJobs } from './ai/import-columns.jobs';
import { reportCommentJobs } from './ai/report-comment.jobs';
import { creditorRequestAiJobs } from './ai/creditor-request.jobs';
import { caseNoteAiJobs } from './ai/case-note.jobs';
import { emailSubjectAiJobs } from './ai/email-subject.jobs';
import { reportTemplateJobs } from './ai/report-template.jobs';
import { creditorReportJobs } from './ai/creditor-report.jobs';
import { callJobs, readPresence, readRinging, type TelephonySetup } from './modules/calls/calls.jobs';
import { recordingJobs } from './modules/calls/recordings';
import { aiSetup } from './ai/provider';
import { documentJobs } from './modules/documents/documents.jobs';
import { PublishedEmails } from './modules/templates/email-versions';
import { TemplateEngine } from './modules/templates/engine';
import { convertLegacyTemplates, TEMPLATE_CONVERSION_JOB } from './modules/templates/template-conversion';
import { templatePreviewJobs } from './modules/templates/template-preview.jobs';
import { BILLING_FREEZE_JOB, freezeLegacyBilling } from './modules/remittances/billing-freeze';
import { billingPdfJobs } from './modules/remittances/billing-pdf.jobs';
import { ribWriter } from './modules/debtor-access/rib';
import { reportPdfJobs } from './modules/reports/report-pdf';
import { statementPdfJobs } from './modules/partners/statement-pdf';
import { templateTestJobs } from './modules/templates/template-test.jobs';
import { followPlans, planJobs } from './modules/payments/plans.jobs';
import { maintenanceSettingsFrom, maintenanceState } from '@legarec/contracts';
import { creditorFileJobs } from './modules/cases/creditor-files.jobs';
import { receiptJobs } from './modules/payments/receipts.jobs';
import { resendEventJobs } from './modules/reminders/resend-events.jobs';
import { letterEventJobs, sweepLetters, type LetterTracking } from './modules/reminders/letter-events.jobs';
import { letterJobs, letterPreparer } from './modules/reminders/letters.jobs';
import { importedLetterJobs, letterImportJobs } from './modules/reminders/letter-imports.jobs';
import { sendingJobs, sweepSendings } from './modules/reminders/sendings.jobs';
import { CompanyRegisterClient, SimulatedCompanies } from './companies/register';
import { companyRegister } from './letters/companies';
import { LaPosteClient } from './letters/laposte';
import { BodaccClient, BodaccRecords, SimulatedBodacc } from './insolvency/bodacc';
import { SIMULATED_DEBTORS } from './insolvency/bodacc.debtors.sample';
import { SimulatedContacts, SocieteContactsClient } from './companies/societe-contacts';
import { companyContactJobs, followContactSearches, purgeCompanyContacts } from './modules/companies/company-contacts.jobs';
import { companyRecordJobs, completeFromRegister, sweepCompanyRecords } from './modules/companies/company-records.jobs';
import { bodaccDebtorJobs, sweepBodaccDebtors, type BodaccDebtorParts } from './modules/insolvency/bodacc-debtors.jobs';
import { bodaccJobs, queueBodaccRead } from './modules/insolvency/bodacc.jobs';
import { MySendingBoxClient, ProofDownloader, SimulatedLetterList } from './letters/mysendingbox';
import { PdfRenderer } from './platform/pdf/pdf';
import { storageKeys } from './modules/vault/storage-keys';
import { Vault } from './modules/vault/vault';
import { censusMailboxes, mailboxJobs, resealMailboxPasswords, type MailboxParts } from './modules/mailboxes/mailboxes.jobs';
import { SimulatedMailApi } from './modules/mailboxes/ovh';
import { mailboxReadingJobs, readMailboxes, staffEmailJobs } from './modules/emails/emails.jobs';
import { OvhMailServer, SimulatedMailServer } from './modules/emails/mail-server';
import { SimulatedSmsApi } from './modules/sms/sms-api';
import { readSms, readSmsReports, smsJobs, type SmsParts } from './modules/sms/sms.jobs';
import { readLetterPrices } from './modules/reminders/letter-prices.jobs';
import { queueScheduledReports, scheduledReportJobs } from './modules/reports/scheduled-reports.jobs';
import { remittanceMailJobs } from './modules/remittances/remittance-mail.jobs';
import { queueReportNotices, reportNoticeJobs } from './modules/partners/report-notices.jobs';
import { contactMessageJobs, requeueContactMessages } from './modules/site/contact-messages.jobs';
import { creditorRequestJobs } from './modules/cases/creditor-requests.jobs';
import { accountingJobs, ibanDigester, prepareCommissions, syncBank, type AccountingParts } from './modules/accounting/accounting.jobs';
import { GoCardlessFeed, SimulatedBankFeed } from './modules/accounting/bank-feed';
import { Ledgers } from './modules/payments/ledger';
import { Audit } from './platform/audit/audit';
import { planMailJobs } from './modules/payments/plan-signatures.jobs';
import { ClamavScanner, SimulatedScanner } from './platform/scanner/scanner';
import { fileLeft, fileNotCopied, storageFor } from './platform/storage/storage';
import { readWorkerConfig, retiredIn } from './platform/config/config';
import { Database } from './platform/database/database';
import { createLogger } from './platform/logging/logger';
import { startWorkers, type JobHandlers, type ScheduledHandlers, type Workers } from './platform/queue/jobs';
import { checkAntivirus, forgetRepeated, maintenance, operationsAlert, scheduleMaintenance, scheduleRepeated } from './platform/queue/maintenance';
import { OutboxPublisher } from './platform/queue/publisher';
import { connectValkey, whenReady } from './platform/queue/valkey';

const config = readWorkerConfig(process.env);
const logger = createLogger(config.LOG_LEVEL);
// Moved to Paramètres techniques (07/12/2026): a line left in worker.env is ignored, and said, without its value.
for (const name of retiredIn(process.env)) logger.warn({ context: name }, 'retired startup value ignored, set in Paramètres techniques');
const database = new Database(config.JOBS_DATABASE_URL, { poolSize: 8, timeoutMs: 60_000 });
const connection = connectValkey(config.VALKEY_URL, 'jobs');
// The publisher prefers a refusal to a wait: its tasks stay in the table.
const publishing = connectValkey(config.VALKEY_URL, 'api');
for (const link of [connection, publishing]) link.on('error', () => logger.warn('valkey unreachable'));

const publisher = new OutboxPublisher(database, logger, publishing);
// The modes of the services, the AI and the bucket, typed in Paramètres techniques: read again every minute, no restart.
const services = new LiveServices(
  () => database.run({ kind: 'worker', job: 'service-settings' }, (tx) => readServices(tx, config.NODE_ENV)),
  logger,
  config.NODE_ENV,
);
const live = () => services.current;
const ai = () => aiSetup(live().ai);
const emailSettings = () => database.run({ kind: 'worker', job: 'email-settings' }, async (tx) => emailConfigOf(await SettingValues.read(tx), config));
// Next to the folder of the sources, as to that of the programs once built.
const templates = fileURLToPath(new URL('../templates/emails/', import.meta.url));
const vault = new Vault(config);
const simulated = new SimulatedTransport(logger, config.DEV_MAIL_DIR);
// The versions of the transactional e-mails the firm published (lot H3), read before each message; none, the kit.
const publishedEmails = new PublishedEmails();
const emailVersions = () => database.run({ kind: 'worker', job: 'email-versions' }, (tx) => publishedEmails.read(tx));
const emails = new EmailsService(new EmailRenderer(templates), simulated, emailSettings, emailVersions);
// Resend never redirects: a redirection would carry the key and the message elsewhere.
// Each message names its line and where it left from: a copy of this database never takes the events of these messages.
const resend = new ResendClient((url, init) => fetch(url, { ...init, redirect: 'error' }), undefined, environmentOf(config.STAFF_PORTAL_URL));
const clamd = config.CLAMAV_URL ? new URL(config.CLAMAV_URL) : null;
// Without an antivirus in production, received files wait unread; elsewhere, the simulated one.
const scanner = clamd ? new ClamavScanner(clamd.hostname, Number(clamd.port)) : config.NODE_ENV === 'production' ? null : new SimulatedScanner();
// The disk of the server, shared with the API, and the copy in the bucket (13/12/2026): the worker alone has a way out.
// The keys of the bucket, read with the rights of the worker, outside of any task.
const storage = storageFor(config, {
  place: () => Promise.resolve(live().bucket),
  keys: storageKeys(vault, (work) => database.run({ kind: 'worker', job: 'storage-keys' }, work)),
  left: fileLeft(logger),
  notCopied: fileNotCopied(logger),
});
const pdf = new PdfRenderer(config.CHROMIUM_PATH);
const pdfTemplates = fileURLToPath(new URL('../templates/pdf/', import.meta.url));
/** The templates of Paramètres › Modèles, rendered with Handlebars as the espace previews them (13/12/2026). */
const templateEngine = new TemplateEngine(pdfTemplates);
// MySendingBox never redirects either.
const mysendingbox = new MySendingBoxClient((url, init) => fetch(url, { ...init, redirect: 'error' }));
// Nor does La Poste (API Suivi v2): asked about the registered letters posted for real, with the key typed in Secrets.
const laposte = new LaPosteClient((url, init) => fetch(url, { ...init, redirect: 'error' }));
// Nor does the BODACC (open API of the DILA, without a key): a whole day of collective procedures, never a SIREN asked.
const bodacc = new BodaccClient((url, init) => fetch(url, { ...init, redirect: 'error' }));
// The proofs of MySendingBox, on its storage: the signed acknowledgment of a registered letter (question 316), no redirect.
const proofs = new ProofDownloader((url, init) => fetch(url, { ...init, redirect: 'error' }));
// What became of the letters: asked to MySendingBox when a webhook names one, and again by the clock.
const letterTracking: LetterTracking = {
  vault,
  mysendingbox,
  laposte,
  proofs,
  storage,
  real: () => live().letters,
  production: config.NODE_ENV === 'production',
  logger,
};
// 3CX has no test mode: simulated outside production, whatever the vault holds (lot T), and in production until
// Paramètres techniques › Téléphonie says « Production » (11/12/2026).
const telephony: TelephonySetup = {
  vault,
  production: config.NODE_ENV === 'production',
  real: () => live().telephony,
  api: () => live().telephonyApi,
};
// SMTP and IMAP of the mailboxes of legarec.fr (lot R): OVH has no test mode, so only with the mailboxes in « Production ».
const mail = {
  vault,
  real: () => live().ovh,
  simulated: new SimulatedMailServer(),
  server: new OvhMailServer(),
  renderer: new EmailRenderer(templates),
  settings: emailSettings,
  versions: emailVersions,
  statements: { pdf, templates: pdfTemplates, storage },
};
// The SMS account of SMS Partner (07/12/2026): only in « Production » (Paramètres techniques › SMS); simulated otherwise.
const sms: SmsParts = {
  vault,
  real: () => live().sms,
  api: () => live().api,
  simulated: new SimulatedSmsApi(),
  client: (url, init) => fetch(url, { ...init, redirect: 'error' }),
  portal: config.DEBTOR_PORTAL_URL,
};
// The mailboxes of legarec.fr at OVH (lot R): OVH has no test mode, so only in « Production »; simulated otherwise.
const mailboxes: MailboxParts = {
  vault,
  real: () => live().ovh,
  simulated: new SimulatedMailApi(),
  client: (url, init) => fetch(url, { ...init, redirect: 'error' }),
};
// The BODACC for each company debtor (17/12/2026): its SIREN alone, one call a second at most, in production while
// « BODACC » is on; made up outside production. It never redirects either.
const bodaccDebtors: BodaccDebtorParts = {
  setup: () => live().bodacc,
  real: new BodaccRecords((url, init) => fetch(url, { ...init, redirect: 'error' })),
  simulated: new SimulatedBodacc(SIMULATED_DEBTORS),
  logger,
};
// The register of companies for the company debtors and the creditors (19/12/2026): the SIREN alone, one call a second at
// most, never redirected; made up outside production.
const companyRecords = {
  directory: config.NODE_ENV === 'production' ? new CompanyRegisterClient((url, init) => fetch(url, { ...init, redirect: 'error' })) : new SimulatedCompanies(),
  logger,
};
// The contacts a company publishes (22/12/2026), read in Société Contacts with the SIREN alone, one call every two seconds
// at most, never redirected: its address holds the key. Made up outside production.
const companyContacts = {
  directory: config.NODE_ENV === 'production' ? new SocieteContactsClient((url, init) => fetch(url, { ...init, redirect: 'error' })) : new SimulatedContacts(),
  vault,
  logger,
};
// Comptabilité (17/12/2026): the dedicated account read by GoCardless Bank Account Data in « Production » of Paramètres
// techniques › Banque, read-only and never redirected; simulated otherwise. The associations of a colleague are applied
// through the same code as the page of the case.
const accounting: AccountingParts = {
  vault,
  real: () => live().bank,
  gocardless: new GoCardlessFeed((url, init) => fetch(url, { ...init, redirect: 'error' })),
  simulated: new SimulatedBankFeed(),
  ledgers: new Ledgers(database, new Audit(database)),
  ibanDigest: ibanDigester(config),
  redirect: `${config.STAFF_PORTAL_URL}/comptabilite?onglet=banque`,
  asWorker: (work) => database.run({ kind: 'worker', job: 'accounting' }, work),
  logger,
};
// The phones of the team (24/12/2026), through Firebase, in production once its key is in the vault; never redirected.
const push: PushParts = {
  asWorker: (work) => database.run({ kind: 'worker', job: 'push-notices' }, work),
  vault,
  gateway: new FcmGateway((url, init) => fetch(url, { ...init, redirect: 'error' })),
  real: config.NODE_ENV === 'production',
  logger,
};
const readAllMailboxes = () => readMailboxes((work) => database.run({ kind: 'worker', job: 'imap-read' }, work), { ...mail, logger });
const handlers: JobHandlers = {
  // « Importer depuis MySendingBox » (13/12/2026): the letters sent outside Legarec, read in the name of who asked, with the
  // `live_` key in production whatever the mode of the letters (reading sends nothing); made up otherwise. Once each: a
  // person asks again.
  letter: letterImportJobs({ vault, mysendingbox, simulated: new SimulatedLetterList(), production: config.NODE_ENV === 'production', logger }),
  // The answers of the collaborators by SMS: one try, never twice.
  sms: smsJobs(sms),
  // The messages of the collaborators, from their own mailbox: never through Resend, never twice.
  'staff-email': staffEmailJobs(mail),
  // « Actualiser » in E-mails: the mailboxes read at once.
  imap: mailboxReadingJobs(() => readAllMailboxes()),
  documents: documentJobs(storage, scanner),
  pdf: {
    ...receiptJobs(storage, pdf, pdfTemplates),
    ...planJobs(storage, pdf, pdfTemplates),
    ...templatePreviewJobs(pdf, templateEngine, storage),
    ...billingPdfJobs(pdf, pdfTemplates, storage),
    ...statementPdfJobs(pdf, pdfTemplates),
    ...creditorFileJobs(storage, pdf, pdfTemplates, vault),
    ...reportPdfJobs(pdf, pdfTemplates),
  },
  // The e-mails of the accounts leave by Resend with the key and the domain of the reminders (question 217); without the
  // key outside production, they are simulated. One try: each reaches a person.
  email: {
    ...accountJobs({
      keys: new AuthKeys(config),
      portals: config,
      mail: accountMail({
        asWorker: (work) => database.run({ kind: 'worker', job: 'account-email' }, work),
        vault,
        emails,
        resend,
        production: config.NODE_ENV === 'production',
        real: () => live().resend,
        devRecipients: config.DEV_RECIPIENTS ?? [],
        simulate: (message) => simulated.send(message),
        failed: () => operationsAlert(database, logger, 'ACCOUNT_EMAIL_FAILED'),
      }),
    }),
    // Scheduled reports of « Rapports » (lot U), to members of the team only, each read with their own rights.
    ...scheduledReportJobs({
      asWorker: (work) => database.run({ kind: 'worker', job: 'scheduled-report' }, work),
      vault,
      emails,
      resend,
      pdf,
      templates: pdfTemplates,
      staffPortal: config.STAFF_PORTAL_URL,
      production: config.NODE_ENV === 'production',
      real: () => live().resend,
      devRecipients: config.DEV_RECIPIENTS ?? [],
      simulate: (message) => simulated.send(message),
    }),
    // « Reversement et facture » to the accounts of each creditor paid, once the transfers are marked paid (lot S).
    ...remittanceMailJobs({
      asWorker: (work) => database.run({ kind: 'worker', job: 'remittance-invoice' }, work),
      vault,
      emails,
      resend,
      partnerPortal: config.PARTNER_PORTAL_URL,
      production: config.NODE_ENV === 'production',
      real: () => live().resend,
      devRecipients: config.DEV_RECIPIENTS ?? [],
      simulate: (message) => simulated.send(message),
    }),
    // « Votre rapport mensuel est disponible » to the accounts of a creditor on its reporting day (proposition 13).
    ...reportNoticeJobs({
      asWorker: (work) => database.run({ kind: 'worker', job: 'report-notice' }, work),
      vault,
      emails,
      resend,
      partnerPortal: config.PARTNER_PORTAL_URL,
      production: config.NODE_ENV === 'production',
      real: () => live().resend,
      devRecipients: config.DEV_RECIPIENTS ?? [],
      simulate: (message) => simulated.send(message),
    }),
    // « Une demande du cabinet vous attend » to the accounts of the creditor's space (07/12/2026).
    ...creditorRequestJobs({
      asWorker: (work) => database.run({ kind: 'worker', job: 'creditor-request' }, work),
      vault,
      emails,
      resend,
      partnerPortal: config.PARTNER_PORTAL_URL,
      production: config.NODE_ENV === 'production',
      real: () => live().resend,
      devRecipients: config.DEV_RECIPIENTS ?? [],
      simulate: (message) => simulated.send(message),
    }),
    // The messages of the form of the public site, to the firm (26/12/2026).
    ...contactMessageJobs({
      asWorker: (work) => database.run({ kind: 'worker', job: 'contact-message' }, work),
      vault,
      emails,
      resend,
      production: config.NODE_ENV === 'production',
      real: () => live().resend,
      devRecipients: config.DEV_RECIPIENTS ?? [],
      failed: () => operationsAlert(database, logger, 'CONTACT_EMAIL_FAILED'),
      simulate: (message) => simulated.send(message),
    }),
    // The code of signature of a plan and the confirmation of its signature, the signed PDF joined (question 449).
    ...planMailJobs({
      asWorker: (work) => database.run({ kind: 'worker', job: 'plan-signature' }, work),
      vault,
      emails,
      resend,
      storage,
      debtorPortal: config.DEBTOR_PORTAL_URL,
      production: config.NODE_ENV === 'production',
      real: () => live().resend,
      devRecipients: config.DEV_RECIPIENTS ?? [],
      simulate: (message) => simulated.send(message),
    }),
    // « M’envoyer un test » of an e-mail template, to oneself, with the same key (question 210).
    ...templateTestJobs({
      asWorker: (work) => database.run({ kind: 'worker', job: 'template-test' }, work),
      vault,
      resend,
      engine: templateEngine,
      production: config.NODE_ENV === 'production',
      real: () => live().resend,
      devRecipients: config.DEV_RECIPIENTS ?? [],
      simulate: (message) => simulated.send(message),
    }),
  },
  // The reminders leave by Resend when its key is in the vault; without it outside production, they are simulated. Their
  // own queue, where nothing is ever tried twice.
  reminders: {
    ...sendingJobs({
      database,
      asWorker: (work) => database.run({ kind: 'worker', job: 'case-reminder' }, work),
      vault,
      emails,
      resend,
      production: config.NODE_ENV === 'production',
      real: () => live().resend,
      devRecipients: config.DEV_RECIPIENTS ?? [],
      simulate: (message) => simulated.send(message),
      // « E-mail avec PDF joint »: the letter of the level, as the post would carry it.
      letters: { prepare: letterPreparer({ database, pdf, templates: pdfTemplates, portal: config.DEBTOR_PORTAL_URL, storage }), storage },
      // « E-mail avec lien vers l’espace paiement »: the debtor space, where the proposal of a plan is accepted.
      portal: config.DEBTOR_PORTAL_URL,
    }),
    // The registered letters by MySendingBox (question 210): the `live_` key only with the server in « Production ».
    ...letterJobs({
      database,
      vault,
      storage,
      pdf,
      templates: pdfTemplates,
      mysendingbox,
      asWorker: (work) => database.run({ kind: 'worker', job: 'case-letter' }, work),
      production: config.NODE_ENV === 'production',
      real: () => live().letters,
      portal: config.DEBTOR_PORTAL_URL,
      // The access code only to an establishment of the company known at that address (question 112).
      companies: companyRegister((url, init) => fetch(url, { ...init, redirect: 'error' })),
    }),
  },
  // With what Resend says of the reminders afterwards: nothing leaves from there, and it may wait behind the purge.
  maintenance: {
    ...accessCodeJobs(vault),
    ...resendEventJobs({ logger }),
    ...letterEventJobs(letterTracking),
    // A letter imported and matched with a case: its proofs and its file, asked of MySendingBox (13/12/2026).
    ...importedLetterJobs(letterTracking),
    ...mailboxJobs(mailboxes),
    ...callJobs(telephony),
    // The recordings of the calls whose announcement is confirmed (question 245), copied from 3CX into their bucket.
    ...recordingJobs(telephony),
    // The watch of the BODACC (07/12/2026): the reading queued by the clock, tried again an hour later if it fails.
    ...bodaccJobs({ bodacc, logger }),
    // Comptabilité › Banque: the consent asked of the bank, the associations of a colleague applied.
    ...accountingJobs(accounting),
  },
  // The readings of the BODACC, one after the other: a slow answer holds back nothing else.
  checks: { ...bodaccDebtorJobs(bodaccDebtors), ...companyRecordJobs(companyRecords), ...companyContactJobs(companyContacts) },
  ai: {
    ...aiJobs(ai, vault),
    ...emailAiJobs(ai, vault),
    ...smsAiJobs(ai, vault),
    ...callAiJobs(ai, vault, telephony),
    ...importColumnsJobs(ai, vault),
    ...reportCommentJobs(ai, vault),
    ...creditorRequestAiJobs(ai, vault),
    ...emailSubjectAiJobs(ai, vault),
    ...caseNoteAiJobs(ai, vault),
    ...reportTemplateJobs(ai, vault),
    ...creditorReportJobs(ai, vault),
  },
};
const resealAll = async () => {
  const { resealed, unreadable } = await reseal((work) => database.run({ kind: 'worker', job: 'reseal' }, work), vault);
  if (unreadable) logger.error({ count: unreadable }, 'access codes unreadable');
  else if (resealed) logger.info({ count: resealed }, 'access codes encrypted again');
  const passwords = await resealMailboxPasswords((work) => database.run({ kind: 'worker', job: 'reseal' }, work), vault);
  if (passwords.unreadable) logger.error({ count: passwords.unreadable }, 'mailbox passwords unreadable');
  else if (passwords.resealed) logger.info({ count: passwords.resealed }, 'mailbox passwords encrypted again');
};
let workers: Workers | undefined;
let hourly: NodeJS.Timeout | undefined;
let stopping = false;
/** A task under way ends before the process does. */
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  clearInterval(hourly);
  services.stop();
  await Promise.all([publisher.stop(), workers?.stop()]);
  await pdf.close();
  await database.close();
  connection.disconnect();
  publishing.disconnect();
}
process.once('SIGTERM', () => void stop());
process.once('SIGINT', () => void stop());

async function main() {
  // A queue whose reader starts without Valkey is never read again: waited for, however long it takes.
  await Promise.all([whenReady(connection), whenReady(publishing)]);
  if (stopping) return;
  // Read before the first task: until then, everything is simulated.
  await services.start();
  // Started again by its container, in a clean state.
  const onDead = () => void stop(1);
  const night = maintenance(database, logger, storage, resealAll);
  const writeRib = ribWriter(pdf, pdfTemplates);
  const scheduled: ScheduledHandlers = {
    ...night,
    maintenance: {
      ...night.maintenance,
      // Only the worker reaches clamd: it asks it every 10 minutes, and tells the Developer when it no longer answers.
      ...(scanner ? { 'antivirus-check': async () => void (await checkAntivirus(database, logger, scanner)) } : {}),
      // The calls ringing at 3CX, read every 5 seconds: the window of the incoming call (lot T).
      'tcx-ringing': async () => void (await readRinging((work) => database.run({ kind: 'worker', job: 'tcx-ringing' }, work), telephony, logger)),
      // The state of the extensions at 3CX, read every 15 seconds: the presence of the colleagues on the page Appels (question 243).
      'tcx-presence': async () => void (await readPresence((work) => database.run({ kind: 'worker', job: 'tcx-presence' }, work), telephony, logger)),
      // The watch of the BODACC, at 7:15: the reading of the collective procedures queued once a day.
      'bodacc-watch': async () => {
        if (await queueBodaccRead((work) => database.run({ kind: 'worker', job: 'bodacc-watch' }, work)))
          logger.info({ kind: 'bodacc' }, 'bodacc reading queued');
      },
      // The scheduled reports whose day it is, from 8:00: queued once, one task per recipient.
      // The mailboxes as OVH has them: size, space used, and those made outside the application (question 239).
      'mailbox-census': async () =>
        void (await censusMailboxes((work) => database.run({ kind: 'worker', job: 'mailbox-census' }, work), { ...mailboxes, logger })),
      'scheduled-reports': async () => {
        const queued = await queueScheduledReports((work) => database.run({ kind: 'worker', job: 'scheduled-reports' }, work));
        if (queued) logger.info({ count: queued }, 'scheduled reports queued');
      },
      // The alerts of the Director, by e-mail besides the notification (question 247: no SMS any more).
      'director-alerts': async () => {
        const queued = await queueDirectorAlerts((work) => database.run({ kind: 'worker', job: 'director-alerts' }, work));
        if (queued) logger.info({ count: queued }, 'director alerts queued');
      },
      // What is new, on the phones of whoever it is for.
      'push-notices': async () => {
        const told = await pushNotices(push);
        if (told) logger.info({ count: told }, 'phones told');
      },
      // The monthly reports of the creditors whose reporting day has come, from 8:00: one notice per active account, once.
      // Comptabilité › Commission: the drafts of the month before, one by creditor, each morning (a day missed is caught up).
      'commission-drafts': async () => {
        const added = await prepareCommissions(accounting.asWorker);
        if (added) logger.info({ count: added }, 'commission lines prepared');
      },
      // Comptabilité › Banque: the account read, the sure credits associated, those whose ten minutes are over applied.
      'bank-sync': async () => {
        const done = await syncBank(accounting);
        if (done.added || done.matched || done.applied) logger.info(done, 'bank synchronised');
      },
      'report-notices': async () => {
        const queued = await queueReportNotices((work) => database.run({ kind: 'worker', job: 'report-notices' }, work));
        if (queued) logger.info({ count: queued }, 'report notices queued');
      },
      // The messages of the public site whose task stopped halfway: the Developer is told, and they leave again.
      'contact-messages-sweep': async () => {
        const queued = await requeueContactMessages((work) => database.run({ kind: 'worker', job: 'contact-messages-sweep' }, work));
        if (!queued) return;
        logger.warn({ count: queued }, 'messages of the site queued again');
        await operationsAlert(database, logger, 'CONTACT_EMAIL_FAILED');
      },
    },
    // Something new on a case: its summary, once the case has been quiet for a few minutes (docs/ia.md).
    // No reminder stays queued for ever: abandoned or too old, it fails and the case says so.
    reminders: {
      'sendings-sweep': async () => void (await sweepSendings((work) => database.run({ kind: 'worker', job: 'sendings-sweep' }, work))),
      // What the payment plans become, and the e-mails of their installments (17/12/2026); nothing leaves during a maintenance.
      'plans-follow-up': async () => {
        const maintenanceOn = async () => {
          const [row] = await database.run({ kind: 'public' }, (tx) => tx.$queryRaw<{ state: unknown }[]>`SELECT app.maintenance_state() AS state`);
          return maintenanceState(maintenanceSettingsFrom(row?.state), Date.now()).on;
        };
        const done = await followPlans((work) => database.run({ kind: 'worker', job: 'plans-follow-up' }, work), maintenanceOn);
        if (done.defaulted + done.resumed + done.done + done.expired + done.queued > 0) logger.info({ ...done }, 'payment plans followed');
      },
      // A webhook may be lost: the letters on their way are asked again.
      // What a letter costs, for « Rédaction »: asked once a day, tried again each hour until MySendingBox answers.
      'letter-prices': async () => {
        if (await readLetterPrices((work) => database.run({ kind: 'worker', job: 'letter-prices' }, work), { vault, mysendingbox, real: () => live().letters }))
          logger.info('prices of the letters read');
      },
      'letters-tracking': async () => void (await sweepLetters((work) => database.run({ kind: 'worker', job: 'letters-tracking' }, work), letterTracking)),
    },
    // What arrived in the mailboxes, every few minutes.
    imap: {
      'imap-read': async () => void (await readAllMailboxes()),
    },
    // The answers SMS Partner posted, every minute.
    sms: {
      // And what became of the SMS sent, asked of SMS Partner in one call.
      'sms-read': async () => {
        const asWorker: Parameters<typeof readSms>[0] = (work) => database.run({ kind: 'worker', job: 'sms-read' }, work);
        await readSms(asWorker, { ...sms, logger });
        await readSmsReports(asWorker, { ...sms, logger });
      },
    },
    // The RIB of the payment space, written again within ten minutes of a change of its values (question 273).
    pdf: {
      'rib-pdf': async () => {
        if (await writeRib((work) => database.run({ kind: 'worker', job: 'rib-pdf' }, work))) logger.info('rib written');
      },
      // The PDFs of the documents of Facturation issued before 15/12/2026, frozen once (question 458); nothing once all are.
      [BILLING_FREEZE_JOB]: async () => {
        const frozen = await freezeLegacyBilling({ pdf, templates: pdfTemplates, storage }, (work) =>
          database.run({ kind: 'worker', job: BILLING_FREEZE_JOB }, work),
        );
        if (frozen) logger.info({ count: frozen }, 'billing pdfs frozen');
      },
      // The versions of Paramètres › Modèles written in Handlebars, converted into text or archived once (15/12/2026).
      [TEMPLATE_CONVERSION_JOB]: async () => {
        const done = await convertLegacyTemplates((work) => database.run({ kind: 'worker', job: TEMPLATE_CONVERSION_JOB }, work));
        if (done.converted + done.archived > 0) logger.info({ count: done.converted + done.archived }, 'template versions converted');
      },
    },
    checks: {
      // The company debtors whose BODACC is to read: a case just opened, a SIREN changed, a week passed (17/12/2026).
      'bodacc-debtors-sweep': async () => {
        const queued = await sweepBodaccDebtors((work) => database.run({ kind: 'worker', job: 'bodacc-debtors-sweep' }, work), bodaccDebtors.setup);
        if (queued) logger.info({ count: queued }, 'bodacc readings queued');
      },
      // The companies whose record is to read: a debtor or a creditor just recorded, a month passed (19/12/2026).
      'company-records-sweep': async () => {
        await purgeCompanyContacts((work) => database.run({ kind: 'worker', job: 'company-records-sweep' }, work));
        const queued = await sweepCompanyRecords((work) => database.run({ kind: 'worker', job: 'company-records-sweep' }, work));
        if (queued) logger.info({ count: queued }, 'company readings queued');
        // Then the blanks of the debtors and of the creditors, from the readings kept (23/12/2026).
        const completed = await completeFromRegister((work) => database.run({ kind: 'worker', job: 'company-records-sweep' }, work));
        if (completed) logger.info({ count: completed }, 'records completed from the register');
      },
      // The searches of contacts under way at Société Contacts, until they end (24/12/2026).
      'contact-searches-follow': async () => {
        const ended = await followContactSearches(companyContacts, (work) => database.run({ kind: 'worker', job: 'contact-searches-follow' }, work));
        if (ended) logger.info({ count: ended }, 'searches of contacts ended');
      },
    },
    ai: {
      // The summaries of the cases where something has happened, and the sorting of the e-mails received (docs/ia.md).
      'case-events': async () => {
        await sweepCaseEvents(ai, (work) => database.run({ kind: 'worker', job: 'ai-case-events' }, work));
        await sweepIncomingEmails(ai, (work) => database.run({ kind: 'worker', job: 'ai-email-triage' }, work));
      },
    },
  };
  workers = startWorkers({ database, logger, connection, handlers, scheduled, onDead });
  publisher.start();
  const schedule = () =>
    Promise.all([
      scheduleMaintenance(connection).catch(() => logger.warn('maintenance not scheduled')),
      ...(scanner
        ? [
            scheduleRepeated(connection, { queue: 'maintenance', name: 'antivirus-check', pattern: '*/10 * * * *', attempts: 1 }).catch(() =>
              logger.warn('check of the antivirus not scheduled'),
            ),
          ]
        : []),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'tcx-ringing', pattern: '*/5 * * * * *', attempts: 1 }).catch(() =>
        logger.warn('reading of the incoming calls not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'tcx-presence', pattern: '*/15 * * * * *', attempts: 1 }).catch(() =>
        logger.warn('reading of the presence not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'mailbox-census', pattern: '50 4 * * *', attempts: 1 }).catch(() =>
        logger.warn('reading of the mailboxes at ovh not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'bodacc-watch', pattern: '15 7 * * *', attempts: 1 }).catch(() =>
        logger.warn('watch of the bodacc not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'scheduled-reports', pattern: '*/15 * * * *', attempts: 1 }).catch(() =>
        logger.warn('scheduled reports not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'commission-drafts', pattern: '30 6 * * *', attempts: 1 }).catch(() =>
        logger.warn('commission drafts not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'bank-sync', pattern: '*/5 * * * *', attempts: 1 }).catch(() =>
        logger.warn('reading of the bank not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'report-notices', pattern: '*/15 * * * *', attempts: 1 }).catch(() =>
        logger.warn('report notices not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'contact-messages-sweep', pattern: '*/15 * * * *', attempts: 1 }).catch(() =>
        logger.warn('messages of the site not watched'),
      ),
      scheduleRepeated(connection, { queue: 'pdf', name: 'rib-pdf', pattern: '*/10 * * * *', attempts: 1 }).catch(() => logger.warn('rib not scheduled')),
      scheduleRepeated(connection, { queue: 'pdf', name: BILLING_FREEZE_JOB, pattern: '*/10 * * * *', attempts: 1 }).catch(() =>
        logger.warn('freezing of the billing pdfs not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'pdf', name: TEMPLATE_CONVERSION_JOB, pattern: '*/10 * * * *', attempts: 1 }).catch(() =>
        logger.warn('conversion of the templates not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'reminders', name: 'sendings-sweep', pattern: '*/5 * * * *', attempts: 1 }).catch(() =>
        logger.warn('sweep of the sendings not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'reminders', name: 'plans-follow-up', pattern: '7 * * * *', attempts: 1 }).catch(() =>
        logger.warn('follow-up of the payment plans not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'reminders', name: 'letters-tracking', pattern: '20 */6 * * *', attempts: 1 }).catch(() =>
        logger.warn('tracking of the letters not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'reminders', name: 'letter-prices', pattern: '25 * * * *', attempts: 1 }).catch(() =>
        logger.warn('reading of the prices of the letters not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'imap', name: 'imap-read', pattern: '*/5 * * * *', attempts: 1 }).catch(() =>
        logger.warn('reading of the mailboxes not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'sms', name: 'sms-read', pattern: '* * * * *', attempts: 1 }).catch(() =>
        logger.warn('reading of the sms not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'director-alerts', pattern: '* * * * *', attempts: 1 }).catch(() =>
        logger.warn('alerts of the director not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'maintenance', name: 'push-notices', pattern: '* * * * *', attempts: 1 }).catch(() =>
        logger.warn('notifications of the phones not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'ai', name: 'case-events', pattern: '*/5 * * * *', attempts: 1 }).catch(() =>
        logger.warn('case events of the assistant not scheduled'),
      ),
      // The verification of the e-mail addresses by Hunter.io, removed on 19/12/2026: its schedule lives on in Valkey until it is forgotten.
      forgetRepeated(connection, { queue: 'checks', name: 'email-checks-sweep' }).catch(() => logger.warn('former schedule not forgotten')),
      scheduleRepeated(connection, { queue: 'checks', name: 'company-records-sweep', pattern: '2-59/5 * * * *', attempts: 1 }).catch(() =>
        logger.warn('readings of the companies not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'checks', name: 'contact-searches-follow', pattern: '1-59/2 * * * *', attempts: 1 }).catch(() =>
        logger.warn('searches of contacts not scheduled'),
      ),
      scheduleRepeated(connection, { queue: 'checks', name: 'bodacc-debtors-sweep', pattern: '*/5 * * * *', attempts: 1 }).catch(() =>
        logger.warn('readings of the bodacc for the debtors not scheduled'),
      ),
    ]);
  // Again every hour: the schedule lives in Valkey, and would be lost with it.
  hourly = setInterval(() => void schedule(), 3_600_000);
  await schedule();
  logger.info('worker ready');
}
void main();
