import type { AutomaticEmail } from '@legarec/contracts';
import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import { inject } from 'vitest';
import { emailConfigOf } from '../src/emails/config';
import { EmailsService, type AutomaticMessage } from '../src/emails/emails.service';
import { ResendClient, type HttpClient } from '../src/emails/resend';
import { environmentOf } from '../src/emails/resend-webhook';
import { EmailRenderer, TEMPLATES_DIR } from '../src/emails/renderer';
import { aiJobs } from '../src/ai/ai.jobs';
import { callAiJobs } from '../src/ai/call.jobs';
import { callJobs } from '../src/modules/calls/calls.jobs';
import { recordingJobs } from '../src/modules/calls/recordings';
import { SimulatedTelephony, type Telephony } from '../src/modules/calls/telephony';
import { smsAiJobs } from '../src/ai/sms.jobs';
import { emailAiJobs } from '../src/ai/email.jobs';
import { importColumnsJobs } from '../src/ai/import-columns.jobs';
import { reportCommentJobs } from '../src/ai/report-comment.jobs';
import { creditorRequestAiJobs } from '../src/ai/creditor-request.jobs';
import { caseNoteAiJobs } from '../src/ai/case-note.jobs';
import { emailSubjectAiJobs } from '../src/ai/email-subject.jobs';
import { reportTemplateJobs } from '../src/ai/report-template.jobs';
import { creditorReportJobs } from '../src/ai/creditor-report.jobs';
import type { AiSetup } from '../src/ai/provider';
import { accountMail } from '../src/modules/auth/account-mail';
import { templateTestJobs } from '../src/modules/templates/template-test.jobs';
import { scheduledReportJobs } from '../src/modules/reports/scheduled-reports.jobs';
import type { Attachment } from '../src/emails/resend';
import { accountJobs } from '../src/modules/auth/auth.jobs';
import { AuthKeys } from '../src/modules/auth/keys';
import { accessCodeJobs } from '../src/modules/debtor-access/access-codes.jobs';
import { documentJobs } from '../src/modules/documents/documents.jobs';
import { planJobs } from '../src/modules/payments/plans.jobs';
import { creditorFileJobs } from '../src/modules/cases/creditor-files.jobs';
import { receiptJobs } from '../src/modules/payments/receipts.jobs';
import { PublishedEmails } from '../src/modules/templates/email-versions';
import { PDF_TEMPLATES_DIR, TemplateEngine } from '../src/modules/templates/engine';
import { templatePreviewJobs } from '../src/modules/templates/template-preview.jobs';
import { billingPdfJobs } from '../src/modules/remittances/billing-pdf.jobs';
import { remittanceMailJobs } from '../src/modules/remittances/remittance-mail.jobs';
import { reportNoticeJobs } from '../src/modules/partners/report-notices.jobs';
import { creditorRequestJobs } from '../src/modules/cases/creditor-requests.jobs';
import { contactMessageJobs } from '../src/modules/site/contact-messages.jobs';
import { planMailJobs } from '../src/modules/payments/plan-signatures.jobs';
import { statementPdfJobs } from '../src/modules/partners/statement-pdf';
import { reportPdfJobs } from '../src/modules/reports/report-pdf';
import { resendEventJobs } from '../src/modules/reminders/resend-events.jobs';
import { letterEventJobs, type LetterTracking } from '../src/modules/reminders/letter-events.jobs';
import type { CompanyRegister } from '../src/letters/companies';
import { letterJobs, letterLinks, letterPreparer } from '../src/modules/reminders/letters.jobs';
import { importedLetterJobs, letterImportJobs } from '../src/modules/reminders/letter-imports.jobs';
import { ResendList, SimulatedSentList, type ListClient } from '../src/emails/resend-list';
import { emailImportJobs } from '../src/modules/reminders/email-imports.jobs';
import { sendingJobs } from '../src/modules/reminders/sendings.jobs';
import { LaPosteClient, type TrackingClient } from '../src/letters/laposte';
import { MySendingBoxClient, ProofDownloader, SimulatedLetterList, type FormClient, type ProofClient } from '../src/letters/mysendingbox';
import { PdfRenderer } from '../src/platform/pdf/pdf';
import { fileURLToPath } from 'node:url';
import { SimulatedScanner } from '../src/platform/scanner/scanner';
import { storageFor } from '../src/platform/storage/storage';
import { SettingValues } from '../src/modules/settings/values';
import { Vault } from '../src/modules/vault/vault';
import { mailboxJobs } from '../src/modules/mailboxes/mailboxes.jobs';
import { SimulatedMailApi, type JsonClient } from '../src/modules/mailboxes/ovh';
import { mailboxReadingJobs, readMailboxes, staffEmailJobs } from '../src/modules/emails/emails.jobs';
import { SimulatedMailServer } from '../src/modules/emails/mail-server';
import { SimulatedSmsApi } from '../src/modules/sms/sms-api';
import { smsJobs } from '../src/modules/sms/sms.jobs';
import { Database, type Transaction } from '../src/platform/database/database';
import { createLogger } from '../src/platform/logging/logger';
import { BodaccClient, BodaccRecords, SimulatedBodacc, type BodaccFetch } from '../src/insolvency/bodacc';
import { SIMULATED_DEBTORS } from '../src/insolvency/bodacc.debtors.sample';
import { SimulatedCompanies } from '../src/companies/register';
import { SimulatedContacts } from '../src/companies/societe-contacts';
import { companyContactJobs } from '../src/modules/companies/company-contacts.jobs';
import { secretTestJobs } from '../src/modules/vault/secret-tests.jobs';
import { companyRecordJobs } from '../src/modules/companies/company-records.jobs';
import { bodaccDebtorJobs } from '../src/modules/insolvency/bodacc-debtors.jobs';
import { accountingJobs, ibanDigester, type AccountingParts } from '../src/modules/accounting/accounting.jobs';
import { SimulatedBankFeed, type BankFeed } from '../src/modules/accounting/bank-feed';
import { Ledgers } from '../src/modules/payments/ledger';
import { Audit } from '../src/platform/audit/audit';
import { bodaccJobs } from '../src/modules/insolvency/bodacc.jobs';
import { startWorkers } from '../src/platform/queue/jobs';
import { operationsAlert } from '../src/platform/queue/maintenance';
import { OutboxPublisher } from '../src/platform/queue/publisher';
import { connectValkey } from '../src/platform/queue/valkey';
import type { TestApp } from './app';

/** The addresses of the firm a test key may write to, outside production. */
export const DEV_RECIPIENTS = ['recette@legarec.test'];

export interface Mail {
  name: AutomaticEmail;
  to: string;
  data: Record<string, unknown>;
  subject: string;
  html: string;
}

/**
 * The real worker, whose e-mails go nowhere. `http` stands for Resend, for the reminders and the e-mails of the accounts:
 * without it, a call to a provider fails the test, for no test ever reaches one. `run()` gives the e-mails of the accounts
 * that were simulated, for want of a key.
 */
export function startMailWorker(
  test: TestApp,
  {
    ai,
    http,
    letters,
    postal,
    proofs,
    production = false,
    real = false,
    realLetters = false,
    now,
    ovh,
    companies,
    bodacc,
    telephony,
    bank,
    sentEmails,
  }: {
    ai?: AiSetup;
    http?: HttpClient;
    letters?: FormClient;
    /** Stands for La Poste (API Suivi v2): without it, La Poste cannot be reached. */
    postal?: TrackingClient;
    /** Stands for the storage of the proofs of MySendingBox (question 316): without it, no proof can be downloaded. */
    proofs?: ProofClient;
    production?: boolean;
    real?: boolean;
    realLetters?: boolean;
    now?: () => Date;
    /** Stands for OVH with the mailboxes in « Production »: without it, the simulated OVH answers. */
    ovh?: JsonClient;
    /** Stands for the register of companies (question 112): without it, no letter carries the access code. */
    companies?: CompanyRegister;
    /** Stands for the BODACC (watch of the collective procedures), and the day it is in Paris: without it, it cannot be reached. */
    bodacc?: {
      http: BodaccFetch;
      today?: () => string;
      /** The readings of each debtor (17/12/2026) ask `http` too, as in production; otherwise they are made up. */
      records?: boolean;
    };
    /** Stands for 3CX: without it, the simulated telephony answers, with a short silence for every recording. */
    telephony?: Telephony;
    /** Stands for GoCardless, the reading of the bank « Production »: without it, the simulated provider answers. */
    bank?: BankFeed;
    /** Stands for the list of the e-mails sent by Resend, in production: without it, those made up are read. */
    sentEmails?: ListClient;
  } = {},
) {
  const prefix = `test-${randomBytes(5).toString('hex')}`;
  const logger = createLogger('debug', new Writable({ write: (chunk: Buffer, _encoding, done) => (test.logs.push(chunk.toString()), done()) }));
  const database = new Database(test.database.url('jobs'));
  const valkey = connectValkey(inject('valkeyUrl'), 'jobs');
  const mails: Mail[] = [];
  /** The reminders that left for nobody, for want of a key. */
  const simulated: AutomaticMessage[] = [];
  /** The tests of the templates sent to oneself, for want of a key. */
  const templateTests: AutomaticMessage[] = [];
  /** The scheduled reports that left for nobody, for want of a key, with their PDF and their CSV. */
  const scheduledReports: { message: AutomaticMessage; attachments: readonly Attachment[] }[] = [];
  /** The e-mails of the signatures of plans (question 449), with what was joined. */
  const planMails: { message: AutomaticMessage; attachments: readonly Attachment[] }[] = [];
  /** The pages of the letters, before they became PDF. */
  const letterPages: string[] = [];
  /** The pages of the invoices, credit notes, quotes and contracts, before they became PDF. */
  const billingPages: string[] = [];
  const creditorFilePages: string[] = [];
  const mysendingbox = new MySendingBoxClient(letters ?? (() => Promise.reject(new Error('a test never reaches a provider'))));
  const vault = new Vault(test.config);
  const laposte = new LaPosteClient(postal ?? (() => Promise.reject(new Error('a test never reaches a provider'))));
  const proofDownloader = new ProofDownloader(proofs ?? (() => Promise.reject(new Error('a test never reaches a provider'))));
  const letterTracking: LetterTracking = {
    vault,
    mysendingbox,
    laposte,
    proofs: proofDownloader,
    storage: storageFor(test.config),
    real: () => realLetters,
    // The letters in « Production » only run in production: a test of one stands for production too.
    production: production || realLetters,
    logger,
    ...(now ? { now } : {}),
  };
  const pdf = new PdfRenderer();
  const settings = () => database.run({ kind: 'worker', job: 'email-settings' }, async (tx) => emailConfigOf(await SettingValues.read(tx), test.config));
  // The versions of the transactional e-mails the firm published (lot H3), as the worker reads them before each message.
  const published = new PublishedEmails();
  const versions = () => database.run({ kind: 'worker', job: 'email-versions' }, (tx) => published.read(tx));
  const emails = new EmailsService(
    new EmailRenderer(TEMPLATES_DIR),
    { send: () => Promise.reject(new Error('every e-mail is composed, then sent')) },
    settings,
    versions,
  );
  /** Each message of the accounts, with the template and the data it was written from. */
  const written = new WeakMap<AutomaticMessage, Pick<Mail, 'name' | 'data'>>();
  const composing: Pick<EmailsService, 'compose'> = {
    compose: async (name, to, data) => {
      const message = await emails.compose(name, to, data);
      written.set(message, { name, data: data as Mail['data'] });
      return message;
    },
  };
  const resend = new ResendClient(
    http ?? (() => Promise.reject(new Error('a test never reaches a provider'))),
    undefined,
    environmentOf(test.config.STAFF_PORTAL_URL),
  );
  /** OVH as the worker sees it, outside « Production » of the mailboxes. */
  const mailboxes = new SimulatedMailApi();
  /** SMTP and IMAP of the mailboxes, as the worker sees them outside « Production » of the mailboxes. */
  const mailServer = new SimulatedMailServer();
  /** The SMS account of SMS Partner, as the worker sees it outside « Production » of the SMS. */
  const smsApi = new SimulatedSmsApi();
  const bankFeed = new SimulatedBankFeed();
  const accounting: AccountingParts = {
    vault,
    real: () => Boolean(bank),
    gocardless: bank ?? bankFeed,
    simulated: bankFeed,
    ledgers: new Ledgers(database, new Audit(database)),
    ibanDigest: ibanDigester(test.config),
    redirect: `${test.config.STAFF_PORTAL_URL}/comptabilite?onglet=banque`,
    asWorker: (work) => database.run({ kind: 'worker', job: 'accounting' }, work),
    logger,
  };
  const handlers = {
    // « Importer depuis MySendingBox »: `letters` stands for MySendingBox in production (`production`, or the letters in
    // « Production », `realLetters`), whatever the mode of the letters (13/12/2026).
    letter: letterImportJobs({ vault, mysendingbox, simulated: new SimulatedLetterList(now), production: production || realLetters, logger }),
    sms: smsJobs({
      vault,
      real: () => false,
      api: () => 'https://api.legarec.fr',
      simulated: smsApi,
      client: () => Promise.reject(new Error('a test never reaches a provider')),
      portal: test.config.DEBTOR_PORTAL_URL,
      ...(now ? { now } : {}),
    }),
    'staff-email': staffEmailJobs({
      vault,
      real: () => false,
      simulated: mailServer,
      server: mailServer,
      renderer: new EmailRenderer(TEMPLATES_DIR),
      settings,
      versions,
      statements: { pdf, templates: fileURLToPath(new URL('../templates/pdf/', import.meta.url)), storage: storageFor(test.config) },
    }),
    email: {
      ...accountJobs({
        keys: new AuthKeys(test.config),
        portals: test.config,
        mail: accountMail({
          asWorker: (work) => database.run({ kind: 'worker', job: 'account-email' }, work),
          vault,
          emails: composing,
          resend,
          production,
          real: () => real,
          devRecipients: DEV_RECIPIENTS,
          failed: () => operationsAlert(database, logger, 'ACCOUNT_EMAIL_FAILED'),
          // The page itself is left out of what a failed test prints.
          simulate: (message) =>
            Promise.resolve(
              void mails.push(
                Object.defineProperty({ ...written.get(message)!, to: message.to, subject: message.subject } as Mail, 'html', { value: message.html }),
              ),
            ),
        }),
      }),
      ...templateTestJobs({
        asWorker: (work) => database.run({ kind: 'worker', job: 'template-test' }, work),
        vault,
        resend,
        engine: new TemplateEngine(PDF_TEMPLATES_DIR),
        production,
        real: () => real,
        devRecipients: DEV_RECIPIENTS,
        simulate: (message) => Promise.resolve(void templateTests.push(message)),
      }),
      ...scheduledReportJobs({
        asWorker: (work) => database.run({ kind: 'worker', job: 'scheduled-report' }, work),
        vault,
        emails,
        resend,
        pdf,
        templates: fileURLToPath(new URL('../templates/pdf/', import.meta.url)),
        staffPortal: test.config.STAFF_PORTAL_URL,
        production,
        real: () => real,
        devRecipients: DEV_RECIPIENTS,
        simulate: (message, attachments) => Promise.resolve(void scheduledReports.push({ message, attachments })),
      }),
      ...remittanceMailJobs({
        asWorker: (work) => database.run({ kind: 'worker', job: 'remittance-invoice' }, work),
        vault,
        emails,
        resend,
        partnerPortal: test.config.PARTNER_PORTAL_URL,
        production,
        real: () => real,
        devRecipients: DEV_RECIPIENTS,
        simulate: (message) => Promise.resolve(void simulated.push(message)),
      }),
      ...reportNoticeJobs({
        asWorker: (work) => database.run({ kind: 'worker', job: 'report-notice' }, work),
        vault,
        emails,
        resend,
        partnerPortal: test.config.PARTNER_PORTAL_URL,
        production,
        real: () => real,
        devRecipients: DEV_RECIPIENTS,
        simulate: (message) => Promise.resolve(void simulated.push(message)),
      }),
      ...contactMessageJobs({
        asWorker: (work) => database.run({ kind: 'worker', job: 'contact-message' }, work),
        vault,
        emails,
        resend,
        production,
        real: () => real,
        devRecipients: DEV_RECIPIENTS,
        failed: () => operationsAlert(database, logger, 'CONTACT_EMAIL_FAILED'),
        simulate: (message) => Promise.resolve(void simulated.push(message)),
      }),
      ...planMailJobs({
        asWorker: (work) => database.run({ kind: 'worker', job: 'plan-signature' }, work),
        vault,
        emails,
        resend,
        storage: storageFor(test.config),
        debtorPortal: test.config.DEBTOR_PORTAL_URL,
        production,
        real: () => real,
        devRecipients: DEV_RECIPIENTS,
        simulate: (message, attachments) => Promise.resolve(void planMails.push({ message, attachments })),
      }),
      ...creditorRequestJobs({
        asWorker: (work) => database.run({ kind: 'worker', job: 'creditor-request' }, work),
        vault,
        emails,
        resend,
        partnerPortal: test.config.PARTNER_PORTAL_URL,
        production,
        real: () => real,
        devRecipients: DEV_RECIPIENTS,
        simulate: (message) => Promise.resolve(void simulated.push(message)),
      }),
    },
    reminders: {
      ...sendingJobs({
        database,
        asWorker: (work) => database.run({ kind: 'worker', job: 'case-reminder' }, work),
        vault,
        emails,
        resend,
        production,
        real: () => real,
        devRecipients: DEV_RECIPIENTS,
        simulate: (message) => Promise.resolve(void simulated.push(message)),
        ...(now ? { now } : {}),
        letters: {
          prepare: letterPreparer({
            database,
            pdf: { render: (html) => (letterPages.push(html), pdf.render(html)) },
            templates: fileURLToPath(new URL('../templates/pdf/', import.meta.url)),
            portal: test.config.DEBTOR_PORTAL_URL,
            storage: storageFor(test.config),
            linkFor: letterLinks(new AuthKeys(test.config)),
          }),
          storage: storageFor(test.config),
        },
        portal: test.config.DEBTOR_PORTAL_URL,
      }),
      ...letterJobs({
        database,
        vault,
        storage: storageFor(test.config),
        pdf: { render: (html) => (letterPages.push(html), pdf.render(html)) },
        templates: fileURLToPath(new URL('../templates/pdf/', import.meta.url)),
        mysendingbox,
        asWorker: (work) => database.run({ kind: 'worker', job: 'case-letter' }, work),
        production,
        real: () => realLetters,
        portal: test.config.DEBTOR_PORTAL_URL,
        linkFor: letterLinks(new AuthKeys(test.config)),
        ...(companies ? { companies } : {}),
        ...(now ? { now } : {}),
      }),
    },
    // With what Resend says of the reminders afterwards: nothing leaves from there, and it may wait behind the purge.
    maintenance: {
      ...accountingJobs(accounting),
      ...accessCodeJobs(vault),
      ...resendEventJobs({ logger }),
      ...letterEventJobs(letterTracking),
      ...importedLetterJobs(letterTracking),
      ...mailboxJobs({
        vault,
        real: () => Boolean(ovh),
        simulated: mailboxes,
        client: ovh ?? (() => Promise.reject(new Error('a test never reaches a provider'))),
      }),
      ...callJobs({ vault, production, real: () => true, telephony: telephony ?? new SimulatedTelephony() }),
      ...recordingJobs({ vault, production, real: () => true, telephony: telephony ?? new SimulatedTelephony() }),
      ...bodaccJobs({
        bodacc: new BodaccClient(bodacc?.http ?? (() => Promise.reject(new Error('a test never reaches a provider')))),
        logger,
        ...(bodacc?.today ? { today: bodacc.today } : {}),
      }),
    },
    documents: documentJobs(storageFor(test.config), new SimulatedScanner()),
    // « Actualiser » in E-mails (23/12/2026): the simulated mailboxes, read as the clock does.
    imap: mailboxReadingJobs(() =>
      readMailboxes((work) => database.run({ kind: 'worker', job: 'imap-read' }, work), {
        vault,
        real: () => false,
        simulated: mailServer,
        server: mailServer,
        logger,
      }),
    ),
    checks: {
      // The register of companies (19/12/2026): made up.
      ...emailImportJobs({
        vault,
        resend: new ResendList(sentEmails ?? (() => Promise.reject(new Error('a test never reaches a provider')))),
        simulated: new SimulatedSentList(now),
        production: Boolean(sentEmails),
        logger,
      }),
      ...companyRecordJobs({ directory: new SimulatedCompanies(), logger }),
      ...companyContactJobs({ directory: new SimulatedContacts(), vault, logger, pauseMs: 0 }),
      ...secretTestJobs({ directory: new SimulatedContacts(), vault, logger }),
      // The BODACC of each company debtor (17/12/2026): made up, unless a test stands for the DILA.
      ...bodaccDebtorJobs({
        setup: () => ({ active: true, real: Boolean(bodacc?.records) }),
        // No wait between two calls: the tests ask a few at a time.
        real: new BodaccRecords(bodacc?.http ?? (() => Promise.reject(new Error('a test never reaches a provider'))), 1_000, 0),
        simulated: new SimulatedBodacc(SIMULATED_DEBTORS),
        logger,
        ...(bodacc?.today ? { today: bodacc.today } : {}),
      }),
    },
    pdf: {
      ...receiptJobs(storageFor(test.config), pdf, fileURLToPath(new URL('../templates/pdf/', import.meta.url))),
      ...planJobs(storageFor(test.config), pdf, fileURLToPath(new URL('../templates/pdf/', import.meta.url))),
      ...templatePreviewJobs(pdf, new TemplateEngine(PDF_TEMPLATES_DIR), storageFor(test.config)),
      ...billingPdfJobs(
        { render: (html) => (billingPages.push(html), pdf.render(html)) },
        fileURLToPath(new URL('../templates/pdf/', import.meta.url)),
        storageFor(test.config),
      ),
      ...statementPdfJobs(pdf, fileURLToPath(new URL('../templates/pdf/', import.meta.url))),
      ...creditorFileJobs(
        storageFor(test.config),
        { render: (html) => (creditorFilePages.push(html), pdf.render(html)) },
        fileURLToPath(new URL('../templates/pdf/', import.meta.url)),
        vault,
      ),
      ...reportPdfJobs(pdf, fileURLToPath(new URL('../templates/pdf/', import.meta.url))),
    },
    ai: {
      ...aiJobs(() => ai ?? null, vault),
      ...emailAiJobs(() => ai ?? null, vault),
      ...smsAiJobs(() => ai ?? null, vault),
      ...callAiJobs(() => ai ?? null, vault, { vault, production, real: () => true, telephony: telephony ?? new SimulatedTelephony() }),
      ...importColumnsJobs(() => ai ?? null, vault),
      ...reportCommentJobs(() => ai ?? null, vault),
      ...creditorRequestAiJobs(() => ai ?? null, vault),
      ...emailSubjectAiJobs(() => ai ?? null, vault),
      ...caseNoteAiJobs(() => ai ?? null, vault),
      ...reportTemplateJobs(() => ai ?? null, vault),
      ...creditorReportJobs(() => ai ?? null, vault),
    },
  };
  const workers = startWorkers({ database, logger, connection: valkey, handlers, prefix });
  const publisher = new OutboxPublisher(database, logger, valkey, prefix);
  return {
    prefix,
    valkey,
    simulated,
    templateTests,
    scheduledReports,
    planMails,
    letterPages,
    billingPages,
    /** The pages of « Dossier remis au créancier », before their PDF. */
    creditorFilePages,
    /** What the simulated OVH has of the mailboxes. */
    mailboxes,
    /** What left by SMTP and arrives by IMAP. */
    mailServer,
    smsApi,
    /** Comptabilité: the bank read (`syncBank`), the simulated provider whose lines a test writes. */
    accounting,
    bankFeed,
    /** For what the clock runs on the letters (`sweepLetters`). */
    letterTracking,
    /** With the rights of the worker, for what the clock runs (`sweepSendings`) and what a test asks as the worker. */
    asWorker: <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => database.run({ kind: 'worker', job: 'test' }, work),
    /** Runs everything queued so far, and gives what was sent. */
    run: async (): Promise<Mail[]> => {
      // A worker just started has not reached Valkey yet: publishing then would say nothing of the tasks.
      for (let i = 0; i < 300 && valkey.status !== 'ready'; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
      await publisher.publish();
      // Up to 15 s: a file queues tens of tasks, which took 3.6 s here and over 4 s on a busy runner (20/12/2026).
      for (const end = Date.now() + 15_000; Date.now() < end;) {
        const { rows } = await test.database.admin.query('SELECT 1 FROM outbox WHERE published_at IS NOT NULL AND done_at IS NULL AND failed_at IS NULL');
        if (!rows.length) return mails.splice(0);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error('tasks still running');
    },
    stop: async () => {
      await Promise.all([publisher.stop(), workers.stop()]);
      await pdf.close();
      await database.close();
      valkey.disconnect();
    },
  };
}
export type MailWorker = ReturnType<typeof startMailWorker>;
