import {
  ApercuPdfProvider,
  BarreProgression,
  ConfirmProvider,
  LimiteErreurs,
  PageErreur,
  PageLegale,
  PortailContext,
  referenceErreur,
  SaufMaintenance,
  ToastProvider,
} from '@legarec/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { AccessPage } from '../features/AccessPage';
import { HomePage } from '../features/HomePage';
import { LimitedPage } from '../features/LimitedPage';
import { MessagesPage } from '../features/MessagesPage';
import { PayPage } from '../features/PayPage';
import { PlanPage } from '../features/PlanPage';
import { RequestsPage } from '../features/RequestsPage';
import { debtorKey, useSession, useSessionEnd } from './data';
import { Space } from './Space';

function RequireSession() {
  const { data, isPending, error, refetch } = useSession();
  const { pathname } = useLocation();
  useSessionEnd();
  if (isPending) return null;
  // A single answer that fails changes nothing: what is on screen stays. Without any answer yet, a page says it in plain
  // words (14/12/2026); the session is asked again every 10 seconds, and « Réessayer » asks at once.
  if (data === undefined) return <PageErreur portal="paiement" kind="session" reference={referenceErreur(error)} onRetry={() => void refetch()} />;
  // The page asked for (the link of an e-mail to the plan, question 210) is opened once the debtor has signed in. A path
  // of the space only, which names nobody: never a query nor a fragment.
  // Another debtor in the same tab: nothing of the former one's screens is kept (cases chosen, forms typed).
  return data ? <Outlet key={debtorKey(data)} /> : <Navigate to="/" replace state={{ next: pathname }} />;
}

/** An address that leads nowhere (14/12/2026): back to the space for whoever has opened it, to the access page for the others. */
function NotFound() {
  const { data, isPending } = useSession();
  if (isPending) return null;
  return <PageErreur portal="paiement" kind="not-found" signedIn={!!data} />;
}

export function App() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return (
    <>
      <QueryClientProvider client={client}>
        <BarreProgression />
        <ToastProvider>
          <PortailContext value="paiement">
            <ConfirmProvider>
              <ApercuPdfProvider>
                <SaufMaintenance>
                  {/* A screen that fails shows the page of the incident, never a blank page (14/12/2026). */}
                  <LimiteErreurs portal="paiement">
                    <Routes>
                      <Route path="/mentions-legales" element={<PageLegale page="mentions" noticePath="/debtor/legal-notice" />} />
                      <Route path="/confidentialite" element={<PageLegale page="confidentialite" />} />
                      <Route path="/cookies" element={<PageLegale page="cookies" />} />
                      <Route path="/acces-limite" element={<LimitedPage />} />
                      <Route path="/espace" element={<RequireSession />}>
                        <Route element={<Space />}>
                          <Route index element={<HomePage />} />
                          <Route path="messages" element={<MessagesPage />} />
                          <Route path="demandes" element={<RequestsPage />} />
                          <Route path="payer" element={<PayPage />} />
                          <Route path="echeancier" element={<PlanPage />} />
                        </Route>
                      </Route>
                      <Route path="/" element={<AccessPage />} />
                      {/* The link of a letter, an e-mail or an SMS; anything longer is not a link and finds no page. */}
                      <Route path="/:token" element={<AccessPage />} />
                      <Route path="/:token/echeancier" element={<AccessPage next="/espace/echeancier" />} />
                      <Route path="*" element={<NotFound />} />
                    </Routes>
                  </LimiteErreurs>
                </SaufMaintenance>
              </ApercuPdfProvider>
            </ConfirmProvider>
          </PortailContext>
        </ToastProvider>
      </QueryClientProvider>
    </>
  );
}
