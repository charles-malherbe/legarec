import { use } from 'react';
import { AboutContext, useCall, useLink, usePreferences } from './about';
import css from './StatusBar.module.css';

const PRESENCE = { dispo: 'disponible', pause: 'en pause', absent: 'absent' } as const;
const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** « espace.legarec.fr · connecté », the extension, the last answer of the API and the version, as in the mock-up. */
export function StatusBar({ extension, presence }: { extension: string | null; presence: keyof typeof PRESENCE }) {
  const { version } = use(AboutContext);
  const { online, at } = useLink();
  const { doNotDisturb } = usePreferences();
  const call = useCall();
  const line = call
    ? ['danger', 'appel en cours']
    : doNotDisturb
      ? ['warning', 'ne pas déranger']
      : [presence === 'dispo' ? 'success' : 'warning', PRESENCE[presence]];
  return (
    <footer className={css.root}>
      <span role="status" className={css.item}>
        <span aria-hidden className={css.dot} data-tone={online ? 'success' : 'danger'} />
        espace.legarec.fr · {online ? 'connecté' : 'hors connexion'}
      </span>
      {extension && (
        <span className={css.item}>
          <span aria-hidden className={css.dot} data-tone={line[0]} />
          3CX · poste {extension} · {line[1]}
        </span>
      )}
      <span className={css.space} />
      {at !== null && <span className={css.item}>Mis à jour à {clock.format(at)}</span>}
      <span className={css.item}>Version {version}</span>
    </footer>
  );
}
