import { searchHit } from '@legarec/contracts';
import { api, ApiError } from '@legarec/platform';
import { Bouton, Logo, TexteIdentifiants, useDebouncedValue } from '@legarec/ui';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { z } from 'zod';
import { native, onNative } from '../native/bridge';
import { useFit } from './fit';
import css from './QuickSearch.module.css';

type SearchHit = z.infer<typeof searchHit>;
const SHOWN = 5;

/** « Recherche rapide » (mock-up): above any application, by Ctrl + Alt + L or ⌥ ⌘ L. What it finds opens in the main window. */
export function QuickSearch({ mac }: { mac: boolean }) {
  const box = useFit<HTMLDivElement>();
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [asked] = useDebouncedValue(query.trim(), 200);
  const [found, setFound] = useState<{ query: string; hits: SearchHit[] | null }>({ query: '', hits: [] });
  const [at, setAt] = useState(0);
  // Opened again, it starts anew: nothing of the last search stays on the screen of someone else.
  useEffect(
    () =>
      onNative('shown', () => {
        setQuery('');
        setFound({ query: '', hits: [] });
        field.current?.focus();
      }),
    [],
  );
  useEffect(() => {
    if (!asked) return;
    let current = true;
    api(z.array(searchHit), '/search', { method: 'POST', body: { query: asked } })
      .then((hits) => hits.filter((hit) => hit.kind !== 'CREDITOR').slice(0, SHOWN))
      .catch((error: unknown) => {
        // Signed out or locked meanwhile: the main window says so.
        if (error instanceof ApiError && (error.status === 401 || error.status === 423)) native.openPage('/');
        return null;
      })
      .then((hits) => {
        if (!current) return;
        setFound({ query: asked, hits });
        setAt(0);
      });
    return () => {
      current = false;
    };
  }, [asked]);
  const hits = query.trim() ? (found.hits ?? []) : [];
  const answered = !!query.trim() && found.query === query.trim();
  const open = (hit: SearchHit | undefined) => hit && native.openPage(hit.href);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') native.dismiss();
    else if (event.key === 'ArrowDown' && hits.length) setAt((at + 1) % hits.length);
    else if (event.key === 'ArrowUp' && hits.length) setAt((at - 1 + hits.length) % hits.length);
    else if (event.key === 'Enter') open(hits[at]);
    else return;
    event.preventDefault();
  };
  return (
    <div ref={box} role="dialog" aria-label="Recherche rapide" className={css.root} onKeyDown={onKey}>
      <div className={css.head}>
        <Logo size="md" iconOnly label="" />
        <input
          ref={field}
          autoFocus
          type="text"
          role="combobox"
          aria-label="Rechercher un débiteur"
          aria-expanded={hits.length > 0}
          aria-controls="resultats"
          aria-activedescendant={hits[at] ? `resultat-${at}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Nom, SIRET ou dossier"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Bouton variant="secondary" size="sm" label="Échap" ariaLabel="Fermer (Échap)" onPress={native.dismiss} />
      </div>
      <ul id="resultats" role="listbox" aria-label="Résultats" className={css.hits}>
        {hits.map((hit, index) => (
          <li
            key={hit.id}
            id={`resultat-${index}`}
            role="option"
            aria-selected={index === at}
            className={css.hit}
            onMouseMove={() => index !== at && setAt(index)}
            onClick={() => open(hit)}
          >
            <strong>{hit.title}</strong>
            <span className={css.sub}>
              <TexteIdentifiants text={hit.sub} />
            </span>
          </li>
        ))}
      </ul>
      <p role="status" className={css.none}>
        {answered && found.hits === null && 'La recherche n’a pas répondu. Vérifiez votre connexion.'}
        {answered && found.hits?.length === 0 && 'Aucun débiteur ne correspond. Essayez un nom ou un SIRET.'}
      </p>
      <p className={css.foot}>{mac ? '⌥ ⌘ L' : 'Ctrl + Alt + L'} ouvre cette recherche depuis n’importe quelle application</p>
    </div>
  );
}
