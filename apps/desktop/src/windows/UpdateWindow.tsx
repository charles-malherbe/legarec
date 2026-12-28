import { Bouton, FenetreModale, Progression } from '@legarec/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { native, onNative } from '../native/bridge';
import css from './UpdateWindow.module.css';

/** Looked for a little after the start, then as often: an application left open for days finds its updates too. */
const FIRST_MS = 20_000;
const EVERY_MS = 6 * 60 * 60_000;

type Step =
  | { name: 'none' }
  | { name: 'latest' }
  | { name: 'off' }
  | { name: 'found' | 'ready'; version: string }
  | { name: 'downloading'; version: string; percent: number }
  | { name: 'failed'; version: string | null };

const TITLES: Record<Exclude<Step['name'], 'none'>, string> = {
  latest: 'Legarec est à jour',
  off: 'Mises à jour automatiques indisponibles',
  found: 'Une mise à jour est disponible',
  downloading: 'Téléchargement…',
  ready: 'Prête à installer',
  failed: 'La mise à jour n’a pas abouti',
};
const TEXTS = {
  latest: 'Vous avez la dernière version.',
  off: 'Cette version ne se met pas à jour d’elle-même. Demandez la nouvelle version à votre cabinet.',
  found: 'L’installation prend moins d’une minute. Le travail en cours est conservé.',
  ready: 'Legarec redémarre et rouvre votre fenêtre au même endroit.',
  failed: 'Vérifiez votre connexion, puis réessayez. Votre version actuelle continue de fonctionner.',
};

/** « Une mise à jour est disponible » (mock-up): offered, never installed by itself. */
export function UpdateWindow() {
  const [step, setStep] = useState<Step>({ name: 'none' });
  const shown = useRef(false);
  useEffect(() => {
    shown.current = step.name !== 'none';
  }, [step]);
  const look = useCallback(async (asked: boolean) => {
    try {
      const found = await native.checkUpdate();
      if (found) setStep((now) => (now.name === 'downloading' || now.name === 'ready' ? now : { name: 'found', version: found.version }));
      else if (asked) setStep({ name: 'latest' });
    } catch (error) {
      if (asked) setStep(error === 'OFF' ? { name: 'off' } : { name: 'failed', version: null });
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void look(false), FIRST_MS);
    const next = setInterval(() => void look(false), EVERY_MS);
    const stops = [
      onNative<string>('do', (action) => void (action === 'update' && look(true))),
      // The API refuses this version, and says so at each answer: looked for once, not again while the window is open.
      onNative('outdated', () => void (shown.current || look(true))),
    ];
    return () => {
      clearTimeout(first);
      clearInterval(next);
      for (const stop of stops) stop();
    };
  }, [look]);
  useEffect(
    () =>
      onNative<{ received: number; total: number | null }>('update', ({ received, total }) =>
        setStep((now) => (now.name === 'downloading' && total ? { ...now, percent: Math.min(100, Math.round((received / total) * 100)) } : now)),
      ),
    [],
  );
  const download = async (version: string) => {
    setStep({ name: 'downloading', version, percent: 0 });
    try {
      await native.downloadUpdate();
      setStep({ name: 'ready', version });
    } catch {
      setStep({ name: 'failed', version });
    }
  };
  if (step.name === 'none') return null;
  const close = () => setStep({ name: 'none' });
  const version = 'version' in step ? step.version : null;
  return (
    <FenetreModale open size="form" title={TITLES[step.name]} description={version && `Version ${version} · signée par Legarec`} onClose={close}>
      <div className={css.root}>
        {step.name === 'downloading' ? (
          <>
            <Progression value={step.percent} label="Téléchargement" />
            <p>{step.percent} % téléchargés</p>
          </>
        ) : (
          <p>{TEXTS[step.name]}</p>
        )}
        <div className={css.actions}>
          {step.name === 'latest' || step.name === 'off' ? (
            <Bouton label="Fermer" onPress={close} />
          ) : (
            <Bouton variant="secondary" label="Plus tard" onPress={close} />
          )}
          {step.name === 'found' && <Bouton label="Installer" onPress={() => void download(step.version)} />}
          {step.name === 'ready' && (
            <Bouton label="Redémarrer" onPress={() => void native.installUpdate().catch(() => setStep({ name: 'failed', version: step.version }))} />
          )}
          {step.name === 'failed' && <Bouton label="Réessayer" onPress={() => void (step.version ? download(step.version) : look(true))} />}
        </div>
      </div>
    </FenetreModale>
  );
}
