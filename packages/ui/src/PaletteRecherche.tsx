import { Spotlight, useSpotlight, type SpotlightStore } from '@mantine/spotlight';
import '@mantine/spotlight/styles.layer.css';
import { useEffect, useId, useLayoutEffect, useReducer, useRef, type ReactNode } from 'react';
import { Alerte } from './Alerte';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { Identifiant, identifierRanges } from './Identifiant';
import type { IconName } from './icons';
import css from './PaletteRecherche.module.css';

/** What a result is: the colour of its mark, those of the mockup (debtor, creditor, invoice, page), or its icon. */
export type SearchHitKind = 'debtor' | 'creditor' | 'invoice' | 'page' | 'action' | 'setting' | 'help';
export interface SearchHit {
  id: string;
  group: string;
  title: string;
  sub: string;
  href: string;
  initials: string;
  kind?: SearchHitKind;
}
export interface PaletteRechercheProps {
  /** Opens and closes it: the shortcuts of the Topbar (« / », Ctrl+K) and its button. */
  store: SpotlightStore;
  onClose: () => void;
  hits: SearchHit[];
  query: string;
  onQuery: (value: string) => void;
  onOpen: (hit: SearchHit) => void;
  /** The API is still asked: a wheel turns in place of the magnifier, and « Recherche… » is said. */
  loading?: boolean;
  /** The API did not answer: said above what was found without it, with « Réessayer » (`onRetry`), never « Aucun résultat ». */
  error?: boolean;
  onRetry?: () => void;
}

/** Debtors and creditors keep their initials; the other results show what they are. */
const ICONS: Partial<Record<SearchHitKind, IconName>> = { invoice: 'invoice', page: 'arrow-right', action: 'plus', setting: 'settings', help: 'help' };

/** Lower case and without accents, as the search compares: each character remembers where it comes from in the text. */
function fold(text: string) {
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const char of text) {
    const part = char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (let index = 0; index < part.length; index += 1) {
      starts.push(at);
      ends.push(at + char.length);
    }
    folded += part;
    at += char.length;
  }
  return { folded, starts, ends };
}

/**
 * Where the words typed are in a text, accents and capitals aside, as `[start, end]` of the text: « batiplus » in
 * « Bâtiplus SAS ». A number is also found without its spaces: « 512334 » in « SIRET 512 334 871 00088 ».
 */
export function matchedParts(text: string, query: string): [number, number][] {
  const words = [...new Set(fold(query).folded.split(/\s+/u).filter(Boolean))];
  if (words.length === 0) return [];
  const { folded, starts, ends } = fold(text);
  // The text without its spaces, and where each of its characters is in the folded text.
  const kept: number[] = [];
  let squeezed = '';
  for (let index = 0; index < folded.length; index += 1) {
    const char = folded.charAt(index);
    if (/\s/u.test(char)) continue;
    kept.push(index);
    squeezed += char;
  }
  const found: [number, number][] = [];
  for (const word of words) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + 1)) found.push([starts[at]!, ends[at + word.length - 1]!]);
    if (/^\d{3,}$/u.test(word))
      for (let at = squeezed.indexOf(word); at >= 0; at = squeezed.indexOf(word, at + 1)) found.push([starts[kept[at]!]!, ends[kept[at + word.length - 1]!]!]);
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of found) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/**
 * The text of a result, the words typed in bold: why it was found. Its SIREN, SIRET and VAT numbers stay whole in an
 * `Identifiant`, out of reach of the click-to-call extension, even when the words typed cover part of them (13/12/2026).
 */
function Marked({ text, query }: { text: string; query: string }) {
  const parts = matchedParts(text, query);
  const marked = (from: number, to: number) => {
    const pieces: ReactNode[] = [];
    let at = from;
    for (const [start, end] of parts) {
      const first = Math.max(start, at);
      const last = Math.min(end, to);
      if (first >= last) continue;
      if (first > at) pieces.push(text.slice(at, first));
      pieces.push(
        <mark key={first} className={css.match}>
          {text.slice(first, last)}
        </mark>,
      );
      at = last;
    }
    if (at < to) pieces.push(text.slice(at, to));
    return pieces;
  };
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of identifierRanges(text)) {
    pieces.push(...marked(at, start));
    pieces.push(
      <Identifiant key={`identifier-${start}`} value={text.slice(start, end)}>
        {marked(start, end)}
      </Identifiant>,
    );
    at = end;
  }
  pieces.push(...marked(at, text.length));
  return <>{pieces}</>;
}

/**
 * The search of the whole application and the moves to its screens, on the Spotlight of Mantine (11/12/2026). What is
 * found comes ready from the API: nothing is filtered here. Spotlight moves the choice with the arrows and opens it with
 * Entrée (`data-action`); what it does not say to screen readers (a list, its options, the one chosen, how many were
 * found) is said here, hence options of our own in a list of our own, which scrolls by itself (13/12/2026).
 */
export function PaletteRecherche({ store, onClose, hits, query, onQuery, onOpen, loading, error, onRetry }: PaletteRechercheProps) {
  const { opened, selected } = useSpotlight(store);
  // The arrows move the choice in the store without a word to who reads it: a key pressed reads it again.
  const [, reread] = useReducer((count: number) => count + 1, 0);
  const id = useId();
  const listId = `palette-${id.replace(/[^\w-]/gu, '')}`;
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const typed = query.trim();
  const busy = !!loading && typed !== '';
  const groups = [...new Set(hits.map((hit) => hit.group))];
  // In the order of the screen, which the arrows follow.
  const ordered = groups.flatMap((group) => hits.filter((hit) => hit.group === group));
  const shown = ordered.map((hit) => hit.id).join('\n');
  // Spotlight looks for the options in the list it is told of: this one.
  useEffect(() => {
    store.updateState((state) => ({ ...state, listId }));
    return () => store.updateState((state) => ({ ...state, listId: '' }));
  }, [store, listId]);
  // The answer comes after the letters: the first of the new list is the one Entrée opens.
  // With the list itself, before a key is pressed on it.
  useLayoutEffect(() => {
    if (!opened) return;
    const options = list.current?.querySelectorAll('[data-action]') ?? [];
    options.forEach((option, index) => option.toggleAttribute('data-selected', index === 0));
    store.setState({ ...store.getState(), selected: options.length > 0 ? 0 : -1 });
  }, [opened, shown, store]);
  /** The mouse chooses as the arrows do: one result marked at a time. */
  const choose = (index: number) => {
    if (store.getState().selected === index) return;
    list.current?.querySelectorAll('[data-action]').forEach((option, at) => option.toggleAttribute('data-selected', at === index));
    store.setState({ ...store.getState(), selected: index });
  };
  const clear = () => {
    onQuery('');
    field.current?.focus();
  };
  const chosen = ordered[selected];
  const count = hits.length;
  // Typed and nothing found (the API having answered): said where the results would be, with a way to start again.
  const nothing = typed !== '' && count === 0 && !error;
  const status = busy
    ? 'Recherche…'
    : typed === '' || (error && count === 0)
      ? ''
      : count === 0
        ? `Aucun résultat pour « ${typed} ».`
        : `${count} résultat${count > 1 ? 's' : ''}`;
  return (
    <Spotlight.Root
      store={store}
      shortcut={null}
      query={query}
      onQueryChange={onQuery}
      size={560}
      yOffset="12vh"
      zIndex={420}
      transitionProps={{ duration: 0 }}
      // The page is neither darkened nor blurred (HANDOFF.md, « Recherche globale »); a click beside the window closes it.
      overlayProps={{ backgroundOpacity: 0, blur: 0 }}
      classNames={{ inner: css.inner, content: css.searchModal, body: css.command }}
      attributes={{ content: { 'aria-label': 'Rechercher dans Legarec' } }}
    >
      <div className={css.commandHead}>
        {busy ? <span aria-hidden className={css.spinner} /> : <Icone icon="search" size={16} />}
        <Spotlight.Search
          ref={field}
          unstyled
          placeholder="Débiteur, SIRET, SIREN, facture…"
          classNames={{ wrapper: css.commandField, input: css.commandInput }}
          maxLength={200}
          onKeyDown={reread}
          data-autofocus
          role="combobox"
          aria-label="Rechercher dans Legarec"
          aria-autocomplete="list"
          aria-expanded={count > 0}
          aria-controls={listId}
          aria-activedescendant={chosen ? `${id}-${selected}` : undefined}
        />
        {query && <Bouton label="Effacer la recherche" icon="x" iconOnly variant="ghost" size="xs" onPress={clear} />}
        {/* On a phone the window takes the whole screen: nothing beside it to click on. */}
        <span className={css.close}>
          <Bouton label="Fermer" variant="ghost" size="sm" onPress={onClose} />
        </span>
      </div>
      {error && (
        <Alerte
          tone="danger"
          compact
          text="Les débiteurs, créanciers et factures n’ont pas pu être cherchés : le serveur n’a pas répondu."
          actionLabel={onRetry ? 'Réessayer' : undefined}
          onAction={() => {
            onRetry?.();
            field.current?.focus();
          }}
          layout={{ margin: 'var(--sp-2)', flex: 'none' }}
        />
      )}
      {/* Always there, so that what changes is said: how many results, « Recherche… », or none. */}
      <p role="status" className={nothing ? css.commandEmpty : css.said}>
        {status}
      </p>
      {nothing && !busy && (
        <div className={css.emptyAction}>
          <Bouton variant="secondary" size="sm" label="Effacer la recherche" onPress={clear} />
        </div>
      )}
      <div ref={list} id={listId} role="listbox" aria-label="Résultats" aria-busy={busy || undefined} hidden={count === 0} className={css.commandList}>
        {groups.map((group, position) => (
          <div key={group} role="group" aria-labelledby={`${id}-group-${position}`}>
            <div id={`${id}-group-${position}`} className={css.commandHeading} role="presentation">
              {group}
            </div>
            {hits
              .filter((hit) => hit.group === group)
              .map((hit) => {
                const index = ordered.indexOf(hit);
                const icon = hit.kind ? ICONS[hit.kind] : undefined;
                return (
                  <button
                    type="button"
                    data-action
                    tabIndex={-1}
                    key={hit.id}
                    id={`${id}-${index}`}
                    role="option"
                    aria-selected={index === selected}
                    className={css.commandItem}
                    // The focus stays in the field.
                    onMouseDown={(event) => event.preventDefault()}
                    onPointerMove={() => choose(index)}
                    onClick={() => {
                      onClose();
                      onQuery('');
                      onOpen(hit);
                    }}
                  >
                    <span aria-hidden className={css.hitBadge} data-kind={hit.kind}>
                      {icon ? <Icone icon={icon} size={16} /> : hit.initials}
                    </span>
                    <span className={css.grow}>
                      <span className={css.title}>
                        <Marked text={hit.title} query={typed} />
                      </span>
                      {hit.sub && (
                        <span className={css.hint}>
                          <Marked text={hit.sub} query={typed} />
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
          </div>
        ))}
      </div>
      <div className={css.commandFoot}>
        {count > 0 && (
          <>
            <span>
              <kbd className={css.kbd}>↑</kbd> <kbd className={css.kbd}>↓</kbd> choisir
            </span>
            <span>
              <kbd className={css.kbd}>Entrée</kbd> ouvrir
            </span>
          </>
        )}
        <span>
          <kbd className={css.kbd}>Échap</kbd> fermer
        </span>
      </div>
    </Spotlight.Root>
  );
}
