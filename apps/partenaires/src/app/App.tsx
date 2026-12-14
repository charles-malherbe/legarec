import { cssVariablesResolver, publicTheme } from '@legarec/tokens';
import {
  ActivationPage,
  BarreProgression,
  ConfirmProvider,
  ForgotPasswordPage,
  FormulaireConnexion,
  LimiteErreurs,
  PageErreur,
  PageLegale,
  PortailContext,
  referenceErreur,
  ResetPasswordPage,
  SaufMaintenance,
  ToastProvider,
} from '@legarec/ui';
import { signedIn } from '@legarec/platform';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, Outlet, Route, Routes, useNavigate } from 'react-router';
import { CasesPage } from '../features/CasesPage';
import { DashboardPage } from '../features/DashboardPage';
import { DepositPage } from '../features/DepositPage';
import { DocumentsPage } from '../features/DocumentsPage';
import { HelpPage } from '../features/HelpPage';
import { PayoutsPage } from '../features/PayoutsPage';
import { RequestsPage } from '../features/RequestsPage';
import { CurrentPartner, SESSION_KEY, useSession, useSessionEnd } from './data';
import { Shell } from './Shell';

function RequireSession() {
  const { data, isPending, error, refetch } = useSession();
  useSessionEnd();
  if (isPending) return null;
  // A single answer that fails changes nothing: what is on screen stays. Without any answer yet, a page says that the
  // service does not answer (14/12/2026); the session is asked again every 10 seconds, and « Réessayer » asks at once.
  if (data === undefined) return <PageErreur portal="partenaires" kind="session" reference={referenceErreur(error)} onRetry={() => void refetch()} />;
  return data ? (
    // Another person, another screen: nothing typed, asked nor about to be confirmed by the former one is left.
    <CurrentPartner key={data.userId} value={data}>
      <ToastProvider>
        <ConfirmProvider>
          <Outlet />
        </ConfirmProvider>
      </ToastProvider>
    </CurrentPartner>
  ) : (
    <Navigate to="/connexion" replace />
  );
}
/** An address that leads nowhere (14/12/2026): back to the dashboard once signed in, to the sign-in otherwise. */
function NotFound() {
  const { data, isPending } = useSession();
  if (isPending) return null;
  return <PageErreur portal="partenaires" kind="not-found" signedIn={!!data} />;
}
function LoginPage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const open = async () => {
    // Whoever was there before.
    client.clear();
    signedIn();
    await client.resetQueries({ queryKey: SESSION_KEY });
    await navigate('/');
  };
  return <FormulaireConnexion onSession={() => void open()} />;
}

export function App() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return (
    <MantineProvider theme={publicTheme} cssVariablesResolver={cssVariablesResolver}>
      <QueryClientProvider client={client}>
        <BarreProgression />
        <PortailContext value="partenaires">
          <SaufMaintenance>
            {/* A screen that fails shows the page of the incident, never a blank page (14/12/2026). */}
            <LimiteErreurs portal="partenaires">
              <Routes>
                <Route path="/connexion" element={<LoginPage />} />
                <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
                <Route path="/reinitialisation/:token" element={<ResetPasswordPage />} />
                <Route path="/activation/:token" element={<ActivationPage />} />
                <Route path="/aide" element={<HelpPage />} />
                <Route path="/mentions-legales" element={<PageLegale page="mentions" connexion />} />
                <Route path="/confidentialite" element={<PageLegale page="confidentialite" connexion />} />
                <Route path="/cookies" element={<PageLegale page="cookies" connexion />} />
                <Route element={<RequireSession />}>
                  <Route element={<Shell />}>
                    <Route index element={<DashboardPage />} />
                    <Route path="dossiers" element={<CasesPage />} />
                    <Route path="demandes" element={<RequestsPage />} />
                    <Route path="depot" element={<DepositPage />} />
                    <Route path="reversements" element={<PayoutsPage />} />
                    <Route path="releves" element={<DocumentsPage />} />
                  </Route>
                </Route>
                {/* A page of its own, signed in or not (14/12/2026), instead of a line in the frame of the portal. */}
                <Route path="*" element={<NotFound />} />
              </Routes>
            </LimiteErreurs>
          </SaufMaintenance>
        </PortailContext>
      </QueryClientProvider>
    </MantineProvider>
  );
}
