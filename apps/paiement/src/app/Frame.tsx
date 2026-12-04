import { toTelHref } from '@legarec/platform';
import {
  AnnonceDePage,
  basculerMalvoyant,
  BoutonsAffichage,
  EntetePublique,
  Icone,
  PiedDePage,
  useAffichageAppareil,
  type EntetePubliqueProps,
} from '@legarec/ui';
import type { ReactNode } from 'react';
import css from './Debtor.module.css';

/** `creditor` is only given once the access code has been verified. */
export function Frame({ children, nav, tools, creditor }: { children: ReactNode; nav?: EntetePubliqueProps['nav']; tools?: ReactNode; creditor?: string }) {
  // No account: the display stays on the device.
  const [shown, show] = useAffichageAppareil();
  return (
    <div data-brand className={css.root}>
      <a href="#contenu" className={css.skip}>
        Aller au contenu
      </a>
      <EntetePublique subtitle="Cabinet de recouvrement" homeHref={nav ? '/espace' : '/'} maxWidth="1128px" nav={nav}>
        <span className={css.secure}>
          <Icone icon="lock" size={14} />
          Espace sécurisé
        </span>
        <span className={css.question}>
          Une question ?{' '}
          <a href={toTelHref('01 87 88 02 98')} aria-label="Appeler Legarec au 01 87 88 02 98">
            01 87 88 02 98
          </a>
        </span>
        <BoutonsAffichage
          dark={shown.theme === 'dark'}
          lowVision={shown.display.lowVision}
          onDark={(dark) => show({ ...shown, theme: dark ? 'dark' : 'light' })}
          onLowVision={() => show({ ...shown, display: basculerMalvoyant(shown.display) })}
        />
        {tools}
      </EntetePublique>
      <AnnonceDePage section="Espace débiteur" />
      <main id="contenu" className={css.main} tabIndex={-1}>
        {children}
      </main>
      <PiedDePage mandant={creditor} maxWidth="1032px" />
    </div>
  );
}
