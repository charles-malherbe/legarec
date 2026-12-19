import { cssVariablesResolver, espaceTheme } from '@legarec/tokens';
import {
  ActivationPage,
  BarreProgression,
  ChargementDePage,
  ConfirmProvider,
  EcranVerrouillage,
  FenetresProvider,
  ForgotPasswordPage,
  LimiteErreurs,
  PageErreur,
  PageLegale,
  Reauthentification,
  referenceErreur,
  ResetPasswordPage,
  SaufMaintenance,
  ToastProvider,
} from '@legarec/ui';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router';
import { BillingPage } from '../features/billing/BillingPage';
import { AccountingPage } from '../features/accounting/AccountingPage';
import { EnrichmentPage } from '../features/enrichment/EnrichmentPage';
import { RemittancesPage } from '../features/billing/RemittancesPage';
import { NotificationsPage } from '../features/notifications/NotificationsPage';
import { TeamRoute } from '../features/team/TeamPage';
import { AccountPage } from '../features/account/AccountPage';
import { ArticlePage } from '../features/help/ArticlePage';
import { HelpPage } from '../features/help/HelpPage';
import { SignInHelpPage } from '../features/help/SignInHelpPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { MergeFieldsPage } from '../features/templates/MergeFieldsPage';
import { TemplatePage } from '../features/templates/TemplatePage';
import { TransactionalEmailPage } from '../features/templates/TransactionalEmailPage';
import { CallsPage } from '../features/calls/CallsPage';
import { ComposePage } from '../features/documents/ComposePage';
import { DocumentsPage } from '../features/documents/DocumentsPage';
import { LettersPage } from '../features/documents/LettersPage';
import { EmailsPage } from '../features/emails/EmailsPage';
import { SmsPage } from '../features/sms/SmsPage';
import { CaseFormPage } from '../features/cases/CaseFormPage';
import { ImportPage } from '../features/cases/ImportPage';
import { CasePage } from '../features/cases/CasePage';
import { CasesPage } from '../features/cases/CasesPage';
import { CreditorFormPage } from '../features/creditors/CreditorFormPage';
import { CreditorPage } from '../features/creditors/CreditorPage';
import { CreditorsPage } from '../features/creditors/CreditorsPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { ErrorDemoPage, ErrorPage } from '../features/error/ErrorPage';
import { LitigationPage } from '../features/litigation/LitigationPage';
import { LoginPage } from '../features/login/LoginPage';
import { PlansPage } from '../features/plans/PlansPage';
import { CreditorScopeProvider } from './creditorScope';
import { ready } from './features';
import { SoonPage } from '../features/soon/SoonPage';
import { CurrentUser, isLocked, SESSION_KEY, useSession, useSessionEnd, useUnlock } from './session';
import { Shell } from './Shell';

// FullCalendar is only loaded with the agenda.
const RemindersPage = lazy(() => import('../features/reminders/RemindersPage').then((module) => ({ default: module.RemindersPage })));

const ReportsPage = lazy(() => import('../features/reports/ReportsPage').then((module) => ({ default: module.ReportsPage })));

// Demonstration of the library, left out of production builds.
const LibraryPage = import.meta.env.DEV ? lazy(() => import('../features/library/LibraryPage').then((module) => ({ default: module.LibraryPage }))) : null;

function RequireSession() {
  const { data, isPending, error, refetch } = useSession();
  const client = useQueryClient();
  const { unlock, signOut } = useUnlock();
  useSessionEnd();
  if (isPending) return null;
  // A single answer that fails changes nothing: what is on screen stays. Without any answer yet, the page says that the
  // service does not answer (14/12/2026); the session is asked again every 10 seconds, and « Réessayer » asks at once.
  if (data === undefined) return <PageErreur portal="espace" kind="session" reference={referenceErreur(error)} onRetry={() => void refetch()} />;
  // Locked (12/12/2026): the page is unmounted, and the lock screen alone is left.
  if (isLocked(data)) return <EcranVerrouillage firstName={data.firstName} initials={data.initials} onUnlock={unlock} onSignOut={signOut} />;
  return data ? (
    // Another person, another screen: nothing typed, asked nor about to be confirmed by the former one is left.
    <CurrentUser key={data.userId} value={data}>
      <ToastProvider>
        <ConfirmProvider>
          <CreditorScopeProvider>
            <FenetresProvider>
              <Reauthentification onClosed={() => void client.invalidateQueries({ queryKey: SESSION_KEY })}>
                <Outlet />
              </Reauthentification>
            </FenetresProvider>
          </CreditorScopeProvider>
        </ConfirmProvider>
      </ToastProvider>
    </CurrentUser>
  ) : (
    <Navigate to="/connexion" replace />
  );
}

export function App() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return (
    <MantineProvider theme={espaceTheme} cssVariablesResolver={cssVariablesResolver}>
      <QueryClientProvider client={client}>
        <BarreProgression />
        <SaufMaintenance>
          {/* A screen that fails shows the page of the incident, never a blank page (14/12/2026). */}
          <LimiteErreurs portal="espace">
            <Routes>
              <Route path="/connexion" element={<LoginPage />} />
              <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
              <Route path="/aide-connexion" element={<SignInHelpPage />} />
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
                  <Route path="creanciers/:id" element={<CreditorPage />} />
                  <Route path="creanciers/:id/modifier" element={<CreditorFormPage />} />
                  <Route path="debiteurs" element={<CasesPage />} />
                  <Route path="debiteurs/nouveau" element={<CaseFormPage />} />
                  <Route path="debiteurs/import" element={<ImportPage />} />
                  <Route path="debiteurs/:id" element={<CasePage />} />
                  <Route
                    path="relances"
                    element={
                      <Suspense fallback={<ChargementDePage />}>
                        <RemindersPage />
                      </Suspense>
                    }
                  />
                  <Route path="echeanciers" element={<PlansPage />} />
                  {/* Without their API, « Bientôt disponible », never a screen in error (DECISIONS.md, 28/11/2026). */}
                  <Route path="appels" element={ready('calls') ? <CallsPage /> : <SoonPage feature="calls" />} />
                  <Route path="e-mails" element={ready('emails') ? <EmailsPage /> : <SoonPage feature="emails" />} />
                  <Route path="sms" element={ready('sms') ? <SmsPage /> : <SoonPage feature="sms" />} />
                  <Route path="notifications" element={<NotificationsPage />} />
                  <Route
                    path="rapports"
                    element={
                      <Suspense fallback={<ChargementDePage />}>
                        <ReportsPage />
                      </Suspense>
                    }
                  />
                  <Route path="equipe" element={<TeamRoute />} />
                  <Route path="facturation" element={<BillingPage />} />
                  <Route path="facturation/reversements" element={<RemittancesPage />} />
                  <Route path="comptabilite" element={<AccountingPage />} />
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
                  <Route path="parametres/:section" element={<SettingsPage />} />
                  {LibraryPage && (
                    <Route
                      path="bibliotheque"
                      element={
                        <Suspense fallback={<ChargementDePage />}>
                          <LibraryPage />
                        </Suspense>
                      }
                    />
                  )}
                  <Route path="compte" element={<AccountPage />} />
                  <Route path="aide" element={<HelpPage />} />
                  <Route path="aide/:slug" element={<ArticlePage />} />
                </Route>
              </Route>
              <Route path="*" element={<ErrorPage code={404} />} />
            </Routes>
          </LimiteErreurs>
        </SaufMaintenance>
      </QueryClientProvider>
    </MantineProvider>
  );
}
