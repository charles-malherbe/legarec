import { companyName, debtorCase, type DebtorCase } from '@legarec/contracts';
import { signOut } from '@legarec/platform';
import { Bouton, EtatListe, Onglets, SessionExpiry, useConfirm, useIdle } from '@legarec/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { Outlet, useLocation, useNavigate, useOutletContext } from 'react-router';
import css from './Debtor.module.css';
import { LOGOUT, SESSION_KEY, useApi, useDebtor } from './data';
import { Frame } from './Frame';

export const useCase = () => useOutletContext<DebtorCase>();

/** The sections of the space, as its tabs name them. */
const SECTIONS = [
  { href: '/espace', label: 'Accueil' },
  { href: '/espace/messages', label: 'Messages' },
  { href: '/espace/demandes', label: 'Mes demandes' },
  { href: '/espace/payer', label: 'Payer' },
  { href: '/espace/echeancier', label: 'Mon échéancier' },
] as const;

export function Space() {
  const debtor = useDebtor();
  const client = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // The greeting on the first page only (28/12/2026): the others are titled as their tab, and named so in the browser.
  const section = SECTIONS.find((item) => item.href !== '/espace' && item.href === pathname.replace(/\/$/u, ''));
  const [caseId, setCaseId] = useState(debtor.cases[0]?.id ?? '');
  const { data, error, refetch } = useApi(debtorCase, `/debtor/cases/${caseId}`);
  const confirm = useConfirm();
  const leave = useCallback(async () => {
    // Never fails: unreachable, the API is asked again before anyone is shown.
    await signOut(LOGOUT);
    client.clear();
    client.setQueryData(SESSION_KEY, null);
    // Nothing is drawn again by itself once the cache is empty.
    await navigate('/', { replace: true });
  }, [client, navigate]);
  // « Quitter » asks first (05/12/2026); the end of a session for inactivity does not.
  const askLeave = useCallback(
    () =>
      confirm({
        title: 'Quitter votre espace ?',
        body: 'Pour revenir, il faudra vous identifier de nouveau.',
        confirmLabel: 'Quitter',
        onConfirm: leave,
      }),
    [confirm, leave],
  );
  const idle = useIdle(useCallback(() => void leave(), [leave]));
  return (
    <Frame
      creditor={data?.creditor}
      nav={{
        label: 'Sections de votre espace',
        items: SECTIONS.map((item) => (item.href === '/espace/messages' ? { ...item, badge: data?.unread } : item)),
      }}
      tools={<Bouton variant="secondary" size="sm" label="Quitter" onPress={askLeave} />}
    >
      {!data ? (
        <div className={css.panel}>
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </div>
      ) : (
        <>
          <div className={css.heading}>
            <h1>{section ? section.label : `Bonjour ${debtor.greeting}`}</h1>
            {/* With several cases, the open tab under the title already names the case and its creditor. */}
            {debtor.cases.length === 1 && (
              <p>
                Dossier {data.reference} · créance <strong>{companyName(data.creditor)}</strong>
              </p>
            )}
          </div>
          {debtor.cases.length > 1 && (
            // The tabs of the espace (28/12/2026, request of the user), one per case.
            <Onglets
              label="Vos dossiers"
              items={debtor.cases.map((item) => ({
                label: `${item.reference} · ${companyName(item.creditor)}`,
                selected: item.id === caseId,
                pick: () => setCaseId(item.id),
              }))}
            />
          )}
          <Outlet context={data} key={data.id} />
        </>
      )}
      {idle.warning && <SessionExpiry secondsLeft={idle.secondsLeft} onStay={idle.stay} onLogout={() => void leave()} />}
    </Frame>
  );
}
