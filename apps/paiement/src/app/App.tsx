import { cssVariablesResolver, publicTheme } from '@legarec/tokens';
import { BarreProgression, ConfirmProvider, EtatListe, PageLegale, SaufMaintenance, ToastProvider } from '@legarec/ui';
import { MantineProvider } from '@mantine/core';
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
import { Frame } from './Frame';
import { Space } from './Space';

function RequireSession() {
  const { data, isPending, isError, refetch } = useSession();
  const { pathname } = useLocation();
  useSessionEnd();
  if (isPending) return null;
  if (isError)
    return (
      <Frame>
        <EtatListe kind="error" onAction={() => void refetch()} />
      </Frame>
    );
  // The page asked for (the link of an e-mail to the plan, question 210) is opened once the debtor has signed in. A path
  // of the space only, which names nobody: never a query nor a fragment.
  // Another debtor in the same tab: nothing of the former one's screens is kept (cases chosen, forms typed).
  return data ? <Outlet key={debtorKey(data)} /> : <Navigate to="/" replace state={{ next: pathname }} />;
}

export function App() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  return (
    <MantineProvider theme={publicTheme} cssVariablesResolver={cssVariablesResolver}>
      <QueryClientProvider client={client}>
        <BarreProgression />
        <ToastProvider>
          <ConfirmProvider>
            <SaufMaintenance>
              <Routes>
                <Route path="/mentions-legales" element={<PageLegale page="mentions" />} />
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
                <Route path="/:token" element={<AccessPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </SaufMaintenance>
          </ConfirmProvider>
        </ToastProvider>
      </QueryClientProvider>
    </MantineProvider>
  );
}
