import { companyName, personName, portalRequests, sirenText } from '@legarec/contracts';
import { signOut } from '@legarec/platform';
import {
  AnnonceDePage,
  Bouton,
  BoutonsAffichage,
  EntetePublique,
  Identifiant,
  PiedDePage,
  SessionExpiry,
  useAffichageProfil,
  useConfirm,
  useIdle,
  BandeauMaintenance,
  BoutonLibre,
} from '@legarec/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Outlet, useNavigate } from 'react-router';
import css from './Portal.module.css';
import { SESSION_KEY, useApi, usePartner, useSaveDisplay } from './data';

export function Shell() {
  const user = usePartner();
  const client = useQueryClient();
  const navigate = useNavigate();
  const saveDisplay = useSaveDisplay();
  // The display of the profile, on every device (DECISIONS.md, 28/11/2026).
  const shown = user.preferences;
  useAffichageProfil(shown, (device) => void saveDisplay(device));
  const confirm = useConfirm();
  // The requests that wait for an answer, on the tab « Demandes » (question 358): those of a closed case wait no more.
  const requests = useApi(portalRequests, '/portal/requests');
  const waiting = requests.data?.items.filter((item) => item.state === 'OPEN' && !item.closed).length ?? 0;
  const logout = useCallback(async () => {
    await signOut();
    client.clear();
    client.setQueryData(SESSION_KEY, null);
    // Nothing is drawn again by itself once the cache is empty.
    await navigate('/connexion');
  }, [client, navigate]);
  // A click on « Se déconnecter » asks first (05/12/2026); the end of a session for inactivity does not.
  const askLogout = useCallback(
    () =>
      confirm({
        title: 'Se déconnecter ?',
        body: 'Vous quitterez votre session sur cet appareil. Ce qui n’est pas enregistré sera perdu.',
        confirmLabel: 'Se déconnecter',
        onConfirm: logout,
      }),
    [confirm, logout],
  );
  const idle = useIdle(
    useCallback(() => void logout(), [logout]),
    useCallback(() => void client.refetchQueries({ queryKey: SESSION_KEY }), [client]),
  );
  return (
    <div data-brand className={css.root}>
      <a href="#contenu" className={css.skip}>
        Aller au contenu
      </a>
      <EntetePublique
        subtitle="Espace créancier"
        after={
          <span className={css.creditor}>
            <span aria-hidden className={css.initials}>
              {user.creditor.initials}
            </span>
            <span className={css.lines}>
              <strong>{companyName(user.creditor.name)}</strong>
              <small>
                SIREN <Identifiant value={sirenText(user.creditor.siren)} />
              </small>
            </span>
          </span>
        }
        nav={{
          label: "Sections de l'espace créancier",
          items: [
            { href: '/', label: 'Tableau de bord' },
            { href: '/dossiers', label: 'Mes dossiers' },
            // In pale gold, as what waits for an action in the menu of the espace.
            {
              href: '/demandes',
              label: 'Demandes',
              badge: waiting,
              badgeLabel: waiting > 1 ? 'demandes en attente' : 'demande en attente',
              badgeTone: 'action',
            },
            { href: '/depot', label: 'Déposer des créances' },
            { href: '/reversements', label: 'Reversements' },
            { href: '/releves', label: 'Relevés et rapports' },
          ],
        }}
      >
        {/* On a phone, its tab just under is enough (23/12/2026). */}
        <span className={css.deposit}>
          <Bouton label="Déposer des créances" href="/depot" />
        </span>
        <BoutonsAffichage value={shown} onChange={(next) => void saveDisplay(next)} />
        <span className={css.creditor}>
          {/* The disc of the account as in the bar of the espace (28/12/2026): marine, the initials in white; the name is beside it. */}
          <span aria-hidden className={css.person}>
            {`${user.firstName.charAt(0)}${user.lastName.charAt(0)}`.toUpperCase()}
          </span>
          <span className={css.lines}>
            <strong>{personName(user.firstName, user.lastName)}</strong>
            <BoutonLibre className={css.logout} onClick={askLogout}>
              Se déconnecter
            </BoutonLibre>
          </span>
        </span>
      </EntetePublique>
      <AnnonceDePage section="Espace créancier" />
      <main id="contenu" className={css.main} tabIndex={-1}>
        {/* « Prévenir les utilisateurs » (17/12/2026): a scheduled maintenance, announced by the API. */}
        <BandeauMaintenance />
        <Outlet />
      </main>
      <PiedDePage helpHref="/aide" maxWidth="1320px" />
      {idle.warning && <SessionExpiry secondsLeft={idle.secondsLeft} onStay={idle.stay} onLogout={() => void logout()} />}
    </div>
  );
}
