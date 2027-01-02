import {
  ActivationPage,
  BarreProgression,
  ApercuPdfProvider,
  ConfirmProvider,
  EcranVerrouillage,
  FenetresProvider,
  ForgotPasswordPage,
  PageLegale,
  Reauthentification,
  RechercheUnique,
  ResetPasswordPage,
  SaufMaintenance,
  ToastProvider,
} from '@legarec/ui';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { lazy, use, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { ApplicationPage } from '../features/application/ApplicationPage';
import { SignInHelpPage } from '../features/help/SignInHelpPage';
import { ErrorBoundary, ErrorDemoPage, ErrorPage, ErrorScreen, LostPage } from '../features/error/ErrorPage';
import { LoginPage } from '../features/login/LoginPage';
import { CreditorScopeProvider } from './creditorScope';
import { ready } from './features';
import { HostContext } from './host';
import { lazyPage } from './lazyPage';
import { SoonPage } from '../features/soon/SoonPage';
import { Ouverture } from './Ouverture';
import { CurrentUser, isLocked, SESSION_KEY, useSession, useSessionEnd, useUnlock } from './session';
import { Shell } from './Shell';

// Each page in its own file (19/12/2026); FullCalendar is only loaded with the agenda.
const BillingPage = lazyPage(() => import('../features/billing/BillingPage'), 'BillingPage');
const TreasuryPage = lazyPage(() => import('../features/accounting/TreasuryPage'), 'TreasuryPage');
const EnrichmentPage = lazyPage(() => import('../features/enrichment/EnrichmentPage'), 'EnrichmentPage');
const NotificationsPage = lazyPage(() => import('../features/notifications/NotificationsPage'), 'NotificationsPage');
const TeamRoute = lazyPage(() => import('../features/team/TeamPage'), 'TeamRoute');
const AccountPage = lazyPage(() => import('../features/account/AccountPage'), 'AccountPage');
const ArticlePage = lazyPage(() => import('../features/help/ArticlePage'), 'ArticlePage');
const HelpPage = lazyPage(() => import('../features/help/HelpPage'), 'HelpPage');
const SettingsPage = lazyPage(() => import('../features/settings/SettingsPage'), 'SettingsPage');
const MergeFieldsPage = lazyPage(() => import('../features/templates/MergeFieldsPage'), 'MergeFieldsPage');
const TemplatePage = lazyPage(() => import('../features/templates/TemplatePage'), 'TemplatePage');
const TransactionalEmailPage = lazyPage(() => import('../features/templates/TransactionalEmailPage'), 'TransactionalEmailPage');
const CallsPage = lazyPage(() => import('../features/calls/CallsPage'), 'CallsPage');
const ComposePage = lazyPage(() => import('../features/documents/ComposePage'), 'ComposePage');
const DocumentsPage = lazyPage(() => import('../features/documents/DocumentsPage'), 'DocumentsPage');
const LettersPage = lazyPage(() => import('../features/documents/LettersPage'), 'LettersPage');
const EmailsPage = lazyPage(() => import('../features/emails/EmailsPage'), 'EmailsPage');
const SmsPage = lazyPage(() => import('../features/sms/SmsPage'), 'SmsPage');
const CaseFormPage = lazyPage(() => import('../features/cases/CaseFormPage'), 'CaseFormPage');
const ImportPage = lazyPage(() => import('../features/cases/ImportPage'), 'ImportPage');
const NoteImportPage = lazyPage(() => import('../features/cases/NoteImportPage'), 'NoteImportPage');
const CasePage = lazyPage(() => import('../features/cases/CasePage'), 'CasePage');
const CasesPage = lazyPage(() => import('../features/cases/CasesPage'), 'CasesPage');
const CreditorFormPage = lazyPage(() => import('../features/creditors/CreditorFormPage'), 'CreditorFormPage');
const CreditorPage = lazyPage(() => import('../features/creditors/CreditorPage'), 'CreditorPage');
const CreditorsPage = lazyPage(() => import('../features/creditors/CreditorsPage'), 'CreditorsPage');
const DashboardPage = lazyPage(() => import('../features/dashboard/DashboardPage'), 'DashboardPage');
const LitigationPage = lazyPage(() => import('../features/litigation/LitigationPage'), 'LitigationPage');
const PlansPage = lazyPage(() => import('../features/plans/PlansPage'), 'PlansPage');
const RemindersPage = lazyPage(() => import('../features/reminders/RemindersPage'), 'RemindersPage');
const ReportsPage = lazyPage(() => import('../features/reports/ReportsPage'), 'ReportsPage');

// Demonstration of the library, left out of production builds.
const LibraryPage = import.meta.env.DEV ? lazy(() => import('../features/library/LibraryPage').then((module) => ({ default: module.LibraryPage }))) : null;

function RequireSession() {
  const { data, isPending, error, refetch } = useSession();
  const client = useQueryClient();
  const { unlock, signOut } = useUnlock();
  const { LockFigures } = use(HostContext);
  useSessionEnd();
  if (isPending) return <Ouverture />;
  // A single answer that fails changes nothing: what is on screen stays. Without any answer yet, the page says that the
  // service does not answer (14/12/2026); the session is asked again every 10 seconds, and « Réessayer » asks at once.
  if (data === undefined) return <ErrorScreen kind="session" error={error} onRetry={() => void refetch()} />;
  // Locked (12/12/2026): the page is unmounted, and the lock screen alone is left.
  if (isLocked(data))
    return (
      <EcranVerrouillage firstName={data.firstName} initials={data.initials} figures={LockFigures && <LockFigures />} onUnlock={unlock} onSignOut={signOut} />
    );
  return data ? (
    // Another person, another screen: nothing typed, asked nor about to be confirmed by the former one is left.
    <CurrentUser key={data.userId} value={data}>
      <ToastProvider>
        <ConfirmProvider>
          <ApercuPdfProvider>
            <CreditorScopeProvider>
              <FenetresProvider>
                <Reauthentification onClosed={() => void client.invalidateQueries({ queryKey: SESSION_KEY })}>
                  {/* One search field, the one of the top bar (28/12/2026): no list draws its own. */}
                  <RechercheUnique value>
                    <Outlet />
                  </RechercheUnique>
                </Reauthentification>
              </FenetresProvider>
            </CreditorScopeProvider>
          </ApercuPdfProvider>
        </ConfirmProvider>
      </ToastProvider>
    </CurrentUser>
  ) : (
    <Navigate to="/connexion" replace />
  );
}

/**
 * Comptabilité became the sections « Banque » and « Commission » of Trésorerie (22/12/2026). Its address stays for the links
 * already sent and for the bank, which sends the Director back here after the consent, with its own parameters.
 */
function FormerAccounting() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (!params.has('onglet')) params.set('onglet', 'commission');
  return <Navigate to={`/tresorerie?${params.toString()}`} replace />;
}

/** The page of an address, read with the rest instead of after the session (26/12/2026): the two a window opens on. */
export async function loadPageAt(pathname: string): Promise<void> {
  const page = pathname === '/' ? DashboardPage : /^\/debiteurs\/(?!nouveau$|import$)[^/]+$/u.test(pathname) ? CasePage : null;
  // One that fails is asked again when it is shown.
  await page?.load().catch(() => undefined);
}

/** A page left less than half an hour ago comes back as it was, then is read again (26/12/2026): no skeleton. */
const KEPT = 30 * 60_000;
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, gcTime: KEPT } } });

export function App() {
  const [client] = useState(newClient);
  // The desktop application has its own screens for what goes wrong, and keeps its frame around them (28/12/2026).
  const { Failure, Maintenance, Debtors, Creditor, Account } = use(HostContext);
  return (
    <>
      <QueryClientProvider client={client}>
        <BarreProgression />
        <SaufMaintenance page={Maintenance}>
          {/* A screen that fails shows the page of the incident, never a blank page (14/12/2026). */}
          <ErrorBoundary>
            <Routes>
              <Route path="/connexion" element={<LoginPage />} />
              <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
              <Route path="/aide-connexion" element={<SignInHelpPage />} />
              <Route path="/app" element={<ApplicationPage />} />
              <Route path="/reinitialisation/:token" element={<ResetPasswordPage />} />
              <Route path="/activation/:token" element={<ActivationPage />} />
              <Route path="/mentions-legales" element={<PageLegale page="mentions" connexion />} />
              <Route path="/confidentialite" element={<PageLegale page="confidentialite" connexion />} />
              <Route path="/cookies" element={<PageLegale page="cookies" connexion />} />
              <Route path="/erreur-demo" element={<ErrorDemoPage />} />
              <Route element={<RequireSession />}>
                <Route element={<Shell />}>
                  <Route index element={<DashboardPage />} />
                  <Route path="creanciers" element={<CreditorsPage />} />
                  <Route path="creanciers/nouveau" element={<CreditorFormPage key="new" />} />
                  <Route path="creanciers/:id" element={Creditor ? <Creditor /> : <CreditorPage />} />
                  <Route path="creanciers/:id/modifier" element={<CreditorFormPage />} />
                  <Route path="debiteurs" element={Debtors ? <Debtors /> : <CasesPage />} />
                  <Route path="debiteurs/nouveau" element={<CaseFormPage />} />
                  <Route path="debiteurs/import" element={<ImportPage />} />
                  <Route path="debiteurs/import/notes" element={<NoteImportPage />} />
                  <Route path="debiteurs/:id" element={<CasePage />} />
                  <Route path="relances" element={<RemindersPage />} />
                  <Route path="echeanciers" element={<PlansPage />} />
                  {/* Without their API, « Bientôt disponible », never a screen in error (DECISIONS.md, 28/11/2026). */}
                  <Route path="appels" element={ready('calls') ? <CallsPage /> : <SoonPage feature="calls" />} />
                  <Route path="e-mails" element={ready('emails') ? <EmailsPage /> : <SoonPage feature="emails" />} />
                  <Route path="sms" element={ready('sms') ? <SmsPage /> : <SoonPage feature="sms" />} />
                  <Route path="notifications" element={<NotificationsPage />} />
                  <Route path="rapports" element={<ReportsPage />} />
                  <Route path="equipe" element={<TeamRoute />} />
                  <Route path="facturation" element={<BillingPage />} />
                  <Route path="tresorerie" element={<TreasuryPage />} />
                  <Route path="facturation/reversements" element={<Navigate to="/tresorerie" replace />} />
                  <Route path="comptabilite" element={<FormerAccounting />} />
                  <Route path="enrichissement" element={<EnrichmentPage />} />
                  <Route path="documents" element={<DocumentsPage />} />
                  <Route path="documents/rediger" element={ready('letters') ? <ComposePage /> : <SoonPage feature="letters" />} />
                  <Route path="documents/courriers" element={<LettersPage />} />
                  <Route path="contentieux" element={<LitigationPage />} />
                  <Route path="parametres" element={<SettingsPage />} />
                  <Route path="parametres/champs-de-fusion" element={<MergeFieldsPage />} />
                  <Route path="parametres/modeles/e-mails/:id" element={<TransactionalEmailPage />} />
                  <Route path="parametres/modeles/:id" element={<TemplatePage />} />
                  <Route path="parametres/techniques" element={<SettingsPage key="techniques" scope="techniques" />} />
                  <Route path="parametres/techniques/:section" element={<SettingsPage key="techniques" scope="techniques" />} />
                  {/* The media kit moved to Mon compte (24/12/2026): its former address stays for the links already sent. */}
                  <Route path="parametres/kit" element={<Navigate to="/compte?onglet=kit-media" replace />} />
                  <Route path="parametres/:section" element={<SettingsPage />} />
                  {LibraryPage && <Route path="bibliotheque" element={<LibraryPage />} />}
                  <Route path="compte" element={Account ? <Account /> : <AccountPage />} />
                  <Route path="aide" element={<HelpPage />} />
                  <Route path="aide/:slug" element={<ArticlePage />} />
                  {/* In the application, an address that leads nowhere is said inside the frame, which stays. */}
                  {Failure && <Route path="*" element={<LostPage />} />}
                </Route>
              </Route>
              <Route path="*" element={<ErrorPage code={404} />} />
            </Routes>
          </ErrorBoundary>
        </SaufMaintenance>
      </QueryClientProvider>
    </>
  );
}
