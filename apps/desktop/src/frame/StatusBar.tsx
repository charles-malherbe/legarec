import { use, useEffect, useState } from 'react';
import { native, onNative } from '../native/bridge';
import { AboutContext, useCall, useLink, usePreferences } from './about';
import { PhoneSettings } from './PhoneSettings';
import css from './StatusBar.module.css';

const PRESENCE = { dispo: 'disponible', pause: 'en pause', absent: 'absent' } as const;
const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** « espace.legarec.fr · connecté », the extension, the last answer of the API and the version, as in the mock-up. */
export function StatusBar({ extension, presence }: { extension: string | null; presence: keyof typeof PRESENCE }) {
  const { version } = use(AboutContext);
  const { online, at } = useLink();
  const preferences = usePreferences();
  const { doNotDisturb, widget } = preferences;
  const call = useCall();
  const [settings, setSettings] = useState(false);
  useEffect(() => onNative<string>('do', (action) => action === 'phone' && setSettings(true)), []);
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
      <button type="button" className={css.item} title="Appels avec 3CX" onClick={() => setSettings(true)}>
        <span aria-hidden className={css.dot} data-tone={line[0]} />
        {extension ? `3CX · poste ${extension} · ${line[1]}` : `3CX · ${line[1]}`}
      </button>
      {settings && <PhoneSettings onClose={() => setSettings(false)} />}
      <button
        type="button"
        className={css.item}
        title="Une petite fenêtre avec les chiffres du jour"
        onClick={() => native.widget({ ...preferences, widget: !widget })}
      >
        {widget ? 'Fermer le widget' : 'Ouvrir le widget'}
      </button>
      <span className={css.space} />
      {at !== null && <span className={css.item}>Mis à jour à {clock.format(at)}</span>}
      <span className={css.item}>Version {version}</span>
    </footer>
  );
}
