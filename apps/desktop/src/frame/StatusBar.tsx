import { Icone, type FaitsDePage } from '@legarec/ui';
import { use, useEffect, useState } from 'react';
import { native, onNative } from '../native/bridge';
import { lookForUpdate } from '../windows/lookForUpdate';
import { AboutContext, useCall, useLink, usePreferences } from './about';
import { PhoneSettings } from './PhoneSettings';
import css from './StatusBar.module.css';

const PRESENCE = { dispo: 'disponible', pause: 'en pause', absent: 'absent' } as const;
const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

interface StatusBarProps {
  extension: string | null;
  presence: keyof typeof PRESENCE;
  /** What the page counts, as the « 248 éléments » of a file manager, and the state of its service. */
  page: FaitsDePage | null;
}
/** « api.legarec.fr · connecté », the only server the application talks to (27/12/2026), the extension, the page, the last answer of the API and the version, as in the mock-up; then the search for an update (29/12/2026). */
export function StatusBar({ extension, presence, page }: StatusBarProps) {
  const { version } = use(AboutContext);
  const { online, at } = useLink();
  const preferences = usePreferences();
  const { doNotDisturb, widget } = preferences;
  const call = useCall();
  const [settings, setSettings] = useState(false);
  useEffect(() => onNative<string>('do', (action) => action === 'phone' && setSettings(true)), []);
  // On « Appels », the page follows the line itself.
  const followed = page?.status?.label.startsWith('3CX') ? page.status : undefined;
  const line = call
    ? ['danger', 'appel en cours']
    : doNotDisturb
      ? ['warning', 'ne pas déranger']
      : [presence === 'dispo' ? 'success' : 'warning', PRESENCE[presence]];
  return (
    <footer className={css.root}>
      <span role="status" className={css.item}>
        <span aria-hidden className={css.dot} data-tone={online ? 'success' : 'danger'} />
        api.legarec.fr · {online ? 'connecté' : 'hors connexion'}
      </span>
      <button type="button" className={css.item} title="Appels avec 3CX" onClick={() => setSettings(true)}>
        <span aria-hidden className={css.dot} data-tone={followed?.tone ?? line[0]} />
        {followed ? followed.label : extension ? `3CX · poste ${extension} · ${line[1]}` : `3CX · ${line[1]}`}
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
      <span className={css.page} title={page?.text || undefined}>
        {page?.text}
      </span>
      {page?.status && !followed && (
        <span role="status" className={css.item}>
          <span aria-hidden className={css.dot} data-tone={page.status.tone} />
          {page.status.label}
        </span>
      )}
      {at !== null && <span className={`${css.item} ${css.roomy}`}>Mis à jour à {clock.format(at)}</span>}
      <span className={css.item}>Version {version}</span>
      <button type="button" className={css.item} onClick={lookForUpdate}>
        <Icone icon="refresh" size={14} />
        Rechercher une mise à jour
      </button>
    </footer>
  );
}
