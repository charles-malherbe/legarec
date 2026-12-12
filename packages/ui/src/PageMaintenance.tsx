import { onMaintenance, underMaintenance } from '@legarec/platform';
import { useSyncExternalStore, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import { LienTelephone } from './Contact';
import page from './PageConnexion.module.css';
import css from './PageLegale.module.css';
import { PiedDePage } from './PiedDePage';

/**
 * Mode maintenance (12/12/2026): what the three portals show while the API answers only the Directors and the Developers.
 * « Réessayer » loads the page again; nothing typed was lost, since nothing could be sent.
 */
export function PageMaintenance({ onRetry }: { onRetry: () => void }) {
  return (
    <div data-brand className={css.root}>
      <main className={css.main}>
        <div className={page.step}>
          <div className={page.heading}>
            <h1>Legarec est en maintenance</h1>
            <p>Le service revient dans quelques instants. Merci de votre patience.</p>
          </div>
          <Bouton icon="refresh" label="Réessayer" onPress={onRetry} layout={{ alignSelf: 'flex-start' }} />
          <p className={css.contact}>
            Pour une question urgente, le cabinet répond au <LienTelephone number="01 87 88 02 98" />.
          </p>
        </div>
      </main>
      <PiedDePage />
    </div>
  );
}

/** The portal as it is, or its maintenance page while the API says so. */
export function SaufMaintenance({ children }: { children: ReactNode }) {
  const closed = useSyncExternalStore(onMaintenance, underMaintenance);
  return closed ? <PageMaintenance onRetry={() => window.location.reload()} /> : children;
}
