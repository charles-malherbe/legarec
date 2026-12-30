import type { Provider, Type } from '@nestjs/common';
import { AccountController } from './account/account.controller';
import { PersonalVaultController } from './personal-vault/personal-vault.controller';
import { AccountService } from './account/account.service';
import { Accounts } from './auth/accounts';
import { authController, LockController, PartnerPreferencesController, PreferencesController, ProofController } from './auth/auth.controller';
import { Locks } from './auth/locks';
import { AuthKeys } from './auth/keys';
import { Links } from './auth/links';
import { Proofs } from './auth/proofs';
import { SecondFactors } from './auth/second-factors';
import { SessionResolver, Sessions } from './auth/sessions';
import { SignIn } from './auth/sign-in';
import { SessionViews } from './auth/views';
import { CallsController } from './calls/calls.controller';
import { CallsService } from './calls/calls.service';
import { CallCampaigns } from './calls/campaigns';
import { CasesController } from './cases/cases.controller';
import { CaseCommentsController } from './cases/case-comments';
import { CreditorFilesController } from './cases/creditor-files';
import { CaseNoteDraftsController } from './cases/case-notes';
import { NoteFiles } from './cases/note-files';
import { CreditorRequestsController } from './cases/creditor-requests';
import { DisputeLiftController } from './cases/dispute-lift';
import { CaseHoldController } from './cases/hold';
import { PaymentLinks, PaymentLinksController } from './cases/payment-links';
import { InsolvencyController } from './insolvency/insolvency.controller';
import { EnrichmentClient } from './enrichment/client';
import { EmailCheckController } from './enrichment/email-check.controller';
import { EnrichmentController } from './enrichment/enrichment.controller';
import { CONFIG, type Config } from '../platform/config/config';
import { Database } from '../platform/database/database';
import { CompanyContactsController } from './companies/company-contacts.controller';
import { BodaccController } from './insolvency/bodacc.controller';
import { CaseExchangesService } from './cases/case-exchanges.service';
import { CasesService } from './cases/cases.service';
import { ContactsService } from './cases/contacts.service';
import { CreditorsController } from './creditors/creditors.controller';
import { CreditorAgreements } from './creditors/agreements';
import { CreditorsService } from './creditors/creditors.service';
import { AccessCodes } from './debtor-access/access-codes';
import { DocumentsController } from './documents/documents.controller';
import { DocumentsService } from './documents/documents.service';
import { TemplatesController } from './templates/templates.controller';
import { TemplatesService } from './templates/templates.service';
import { TransactionalEmailsController } from './templates/transactional-emails.controller';
import { TransactionalEmailsService } from './templates/transactional-emails.service';
import { DebtorSignIn } from './auth/debtor-sign-in';
import { PlanCodeCheck } from './auth/plan-codes';
import { DebtorController, StaffPortalController } from './debtor-access/debtor.controller';
import { LimitedSpace } from './debtor-access/limited';
import { PortalMessages } from './debtor-access/portal-messages';
import { DebtorViews } from './debtor-access/debtor-views';
import { PortalController } from './partners/portal.controller';
import { PortalRequestsController } from './partners/portal-requests';
import { ClaimImports } from './partners/imports';
import { PortalService } from './partners/portal.service';
import { DelegationsController } from './delegations/delegations.controller';
import { MembersController } from './members/members.controller';
import { ActivityController } from './members/activity.controller';
import { TeamController } from './members/team.controller';
import { MembersService } from './members/members.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { ReportsController } from './reports/reports.controller';
import { CreditorReportsController } from './reports/creditor-reports.controller';
import { ReportTemplatesController } from './reports/report-templates.controller';
import { ReportsService } from './reports/reports.service';
import { GdprController } from './gdpr/gdpr.controller';
import { BillingController } from './remittances/billing.controller';
import { CreditNotesController } from './remittances/credit-notes.controller';
import { RemittancesController } from './remittances/remittances.controller';
import { HooksController } from './reminders/hooks.controller';
import { RemindersController } from './reminders/reminders.controller';
import { LetterEventsService } from './reminders/letter-events.service';
import { SmsRepliesService } from './sms/sms-replies.service';
import { ResendEventsService } from './reminders/resend-events.service';
import { RemindersService } from './reminders/reminders.service';
import { ScenariosController } from './reminders/scenarios.controller';
import { ScenariosService } from './reminders/scenarios.service';
import { ComposeController } from './reminders/compose.controller';
import { ComposeService } from './reminders/compose.service';
import { MessageCaps } from './reminders/message-caps';
import { SendingsService } from './reminders/sendings.service';
import { UncertainSendingsController } from './reminders/uncertain.controller';
import { LetterImportsController } from './reminders/letter-imports.controller';
import { LetterImportsService } from './reminders/letter-imports.service';
import { EmailImportsController, EmailImportsService } from './reminders/email-imports.controller';
import { UncertainSendingsService } from './reminders/uncertain.service';
import { Clock } from '../platform/clock';
import { AiController } from '../ai/ai.controller';
import { AiJournalController } from '../ai/journal.controller';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';
import { DepositsController } from './deposits/deposits.controller';
import { StaffImportsController } from './deposits/imports.controller';
import { DepositsService } from './deposits/deposits.service';
import { LitigationController } from './litigation/litigation.controller';
import { LitigationService } from './litigation/litigation.service';
import { Ledgers } from './payments/ledger';
import { InterestRatesController, PaymentsController, PlansController } from './payments/payments.controller';
import { Plans } from './payments/plans';
import { PlanSignatureProofs } from './payments/plan-signatures';
import { LEGAL_NOTICE_CONTROLLERS } from './settings/legal-notice.controller';
import { SettingsController } from './settings/settings.controller';
import { AccountingController } from './accounting/accounting.controller';
import { SiteController } from './site/site.controller';
import { FirmSignatureController, FirmSignatures } from './settings/signature';
import { ShellController } from './shell/shell.controller';
import { ServicesStatusController } from './support/services-status.controller';
import { SupportController } from './support/support.controller';
import { SecretsController } from './vault/secrets.controller';
import { ServiceAccountsController, ServiceController } from './service-accounts/service-accounts.controller';
import { ApiKeys } from './auth/api-keys';
import { ServiceTokens } from './auth/service-tokens';
import { ApiKeysController } from './open/api-keys.controller';
import { ApiDescription, DocsController } from './open/docs.controller';
import { OpenController } from './open/open.controller';
import { MailboxesController } from './mailboxes/mailboxes.controller';
import { EmailsController } from './emails/emails.controller';
import { SmsController } from './sms/sms.controller';
import { InternalKeys } from './vault/internal-keys';
import { Vault } from './vault/vault';

/** Routes of the portals, by domain. */
export const controllers: Type[] = [
  authController('staff'),
  authController('partner'),
  PreferencesController,
  PartnerPreferencesController,
  ProofController,
  LockController,
  AccountController,
  PersonalVaultController,
  MembersController,
  DelegationsController,
  SupportController,
  NotificationsController,
  AiController,
  AiJournalController,
  RemindersController,
  ScenariosController,
  UncertainSendingsController,
  LetterImportsController,
  EmailImportsController,
  ComposeController,
  HooksController,
  SiteController,
  LitigationController,
  DepositsController,
  StaffImportsController,
  RemittancesController,
  CreditNotesController,
  BillingController,
  GdprController,
  DashboardController,
  ReportsController,
  CreditorReportsController,
  ReportTemplatesController,
  ActivityController,
  TeamController,
  SecretsController,
  ServiceAccountsController,
  ApiKeysController,
  OpenController,
  DocsController,
  ServiceController,
  MailboxesController,
  EmailsController,
  SmsController,
  SettingsController,
  ...LEGAL_NOTICE_CONTROLLERS,
  AccountingController,
  ServicesStatusController,
  FirmSignatureController,
  CreditorsController,
  CasesController,
  CaseCommentsController,
  CreditorFilesController,
  CaseNoteDraftsController,
  CreditorRequestsController,
  DisputeLiftController,
  CaseHoldController,
  PaymentLinksController,
  InsolvencyController,
  BodaccController,
  CompanyContactsController,
  CallsController,
  PaymentsController,
  PlansController,
  InterestRatesController,
  DocumentsController,
  TemplatesController,
  TransactionalEmailsController,
  DebtorController,
  StaffPortalController,
  PortalController,
  PortalRequestsController,
  ShellController,
  EnrichmentController,
  EmailCheckController,
];
export const providers: Provider[] = [
  AuthKeys,
  Accounts,
  Sessions,
  SessionResolver,
  ServiceTokens,
  ApiKeys,
  ApiDescription,
  SecondFactors,
  SessionViews,
  SignIn,
  Links,
  Proofs,
  Locks,
  AccountService,
  MembersService,
  Vault,
  InternalKeys,
  AccessCodes,
  CreditorsService,
  CreditorAgreements,
  FirmSignatures,
  CasesService,
  NoteFiles,
  CaseExchangesService,
  ContactsService,
  PaymentLinks,
  CallsService,
  CallCampaigns,
  NotificationsService,
  RemindersService,
  ScenariosService,
  SendingsService,
  MessageCaps,
  ComposeService,
  UncertainSendingsService,
  LetterImportsService,
  EmailImportsService,
  ResendEventsService,
  LetterEventsService,
  SmsRepliesService,
  Clock,
  LitigationService,
  DepositsService,
  DashboardService,
  ReportsService,
  Ledgers,
  Plans,
  DocumentsService,
  TemplatesService,
  TransactionalEmailsService,
  DebtorSignIn,
  PlanSignatureProofs,
  PlanCodeCheck,
  DebtorViews,
  PortalMessages,
  LimitedSpace,
  PortalService,
  ClaimImports,
  {
    provide: EnrichmentClient,
    // The key of Secrets et clés first, read in the transaction of the request (app.enrichment_key()).
    useFactory: (config: Config, database: Database, vault: Vault) =>
      new EnrichmentClient(config, async () => {
        const [row] = await database.tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.enrichment_key()`;
        return row?.id && row.value_cipher ? vault.open(row.id, row.value_cipher) : null;
      }),
    inject: [CONFIG, Database, Vault],
  },
];
