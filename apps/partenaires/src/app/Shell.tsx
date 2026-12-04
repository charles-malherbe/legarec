import { signOut } from '@legarec/platform';
import {
  AnnonceDePage,
  Avatar,
  basculerMalvoyant,
  Bouton,
  BoutonsAffichage,
  EntetePublique,
  PiedDePage,
  SessionExpiry,
  useAffichageProfil,
  useIdle,
} from '@legarec/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Outlet, useNavigate } from 'react-router';
import css from './Portal.module.css';
import { SESSION_KEY, usePartner, useSaveDisplay } from './data';

export function Shell() {
  const user = usePartner();
  const client = useQueryClient();
  const navigate = useNavigate();
  const saveDisplay = useSaveDisplay();
  // The display of the profile, on every device (DECISIONS.md, 28/11/2026).
  const shown = user.preferences;
  useAffichageProfil(shown, (device) => void saveDisplay(device));
  const logout = useCallback(async () => {
    await signOut();
    client.clear();
    client.setQueryData(SESSION_KEY, null);
    // Nothing is drawn again by itself once the cache is empty.
    await navigate('/connexion');
  }, [client, navigate]);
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
              <strong>{user.creditor.name}</strong>
              <small>SIREN {user.creditor.siren}</small>
            </span>
          </span>
        }
        nav={{
          label: "Sections de l'espace créancier",
          items: [
            { href: '/', label: 'Tableau de bord' },
            { href: '/dossiers', label: 'Mes dossiers' },
            { href: '/depot', label: 'Déposer des créances' },
            { href: '/reversements', label: 'Reversements' },
            { href: '/releves', label: 'Relevés et rapports' },
          ],
        }}
      >
        <Bouton label="+ Déposer des créances" href="/depot" />
        <BoutonsAffichage
          dark={shown.theme === 'dark'}
          lowVision={shown.display.lowVision}
          onDark={(dark) => void saveDisplay({ display: shown.display, theme: dark ? 'dark' : 'light' })}
          onLowVision={() => void saveDisplay({ theme: shown.theme, display: basculerMalvoyant(shown.display) })}
        />
        <span className={css.creditor}>
          <Avatar title={`${user.firstName} ${user.lastName}`} tone="or" size={40} />
          <span className={css.lines}>
            <strong>
              {user.firstName} {user.lastName}
            </strong>
            <button type="button" className={css.logout} onClick={() => void logout()}>
              Se déconnecter
            </button>
          </span>
        </span>
      </EntetePublique>
      <AnnonceDePage section="Espace créancier" />
      <main id="contenu" className={css.main} tabIndex={-1}>
        <Outlet />
      </main>
      <PiedDePage helpHref="/aide" maxWidth="1320px" />
      {idle.warning && <SessionExpiry secondsLeft={idle.secondsLeft} onStay={idle.stay} onLogout={() => void logout()} />}
    </div>
  );
}
