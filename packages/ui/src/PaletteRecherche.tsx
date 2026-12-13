import { Spotlight, useSpotlight, type SpotlightStore } from '@mantine/spotlight';
import '@mantine/spotlight/styles.layer.css';
import { useId, useLayoutEffect, useReducer, useRef } from 'react';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import css from './PaletteRecherche.module.css';

export interface SearchHit {
  id: string;
  group: string;
  title: string;
  sub: string;
  href: string;
  initials: string;
}
export interface PaletteRechercheProps {
  /** Opens and closes it: the shortcuts of the Topbar (« / », Ctrl+K) and its button. */
  store: SpotlightStore;
  onClose: () => void;
  hits: SearchHit[];
  query: string;
  onQuery: (value: string) => void;
  onOpen: (hit: SearchHit) => void;
  loading?: boolean;
}

/**
 * The search of the whole application and the moves to its screens, on the Spotlight of Mantine (11/12/2026). What is
 * found comes ready from the API: nothing is filtered here. Spotlight moves the choice with the arrows and opens it with
 * Entrée (`data-action`); what it does not say to screen readers (a list, its options, the one chosen) is said here, hence
 * options of our own: those of Spotlight drop their `id`.
 */
export function PaletteRecherche({ store, onClose, hits, query, onQuery, onOpen, loading }: PaletteRechercheProps) {
  const { opened, selected, listId } = useSpotlight(store);
  // The arrows move the choice in the store without a word to who reads it: a key pressed reads it again.
  const [, reread] = useReducer((count: number) => count + 1, 0);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const groups = [...new Set(hits.map((hit) => hit.group))];
  // In the order of the screen, which the arrows follow.
  const ordered = groups.flatMap((group) => hits.filter((hit) => hit.group === group));
  const shown = ordered.map((hit) => hit.id).join('\n');
  // The answer comes after the letters: the first of the new list is the one Entrée opens.
  // With the list itself, before a key is pressed on it.
  useLayoutEffect(() => {
    if (!opened) return;
    const options = list.current?.querySelectorAll('[data-action]') ?? [];
    options.forEach((option, index) => option.toggleAttribute('data-selected', index === 0));
    store.setState({ ...store.getState(), selected: options.length > 0 ? 0 : -1 });
  }, [opened, shown, store]);
  const chosen = ordered[selected];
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
      classNames={{ content: css.searchModal, body: css.command }}
      attributes={{ content: { 'aria-label': 'Rechercher dans Legarec' } }}
    >
      <div className={css.commandHead}>
        <Icone icon="search" size={16} />
        <Spotlight.Search
          unstyled
          placeholder="Débiteur, SIRET, SIREN, facture…"
          classNames={{ wrapper: css.commandField, input: css.commandInput }}
          maxLength={200}
          onKeyDown={reread}
          data-autofocus
          role="combobox"
          aria-label="Rechercher dans Legarec"
          aria-autocomplete="list"
          aria-expanded={hits.length > 0}
          aria-controls={listId || undefined}
          aria-activedescendant={chosen ? `${id}-${selected}` : undefined}
        />
      </div>
      <p className={css.commandEmpty} role="status" hidden={hits.length > 0}>
        {hits.length > 0 ? '' : loading ? 'Recherche…' : `Aucun résultat pour « ${query} ».`}
      </p>
      <Spotlight.ActionsList className={css.commandList} {...(hits.length > 0 ? { role: 'listbox', 'aria-label': 'Résultats' } : {})}>
        <div ref={list} role="presentation">
          {groups.map((group, position) => (
            <div key={group} role="group" aria-labelledby={`${id}-group-${position}`}>
              <div id={`${id}-group-${position}`} className={css.commandHeading} role="presentation">
                {group}
              </div>
              {hits
                .filter((hit) => hit.group === group)
                .map((hit) => {
                  const index = ordered.indexOf(hit);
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
                      onClick={() => {
                        onClose();
                        onQuery('');
                        onOpen(hit);
                      }}
                    >
                      <span aria-hidden className={css.hitBadge}>
                        {hit.initials}
                      </span>
                      <span className={css.grow}>
                        <span>{hit.title}</span>
                        <span className={css.hint}>
                          <TexteIdentifiants text={hit.sub} />
                        </span>
                      </span>
                    </button>
                  );
                })}
            </div>
          ))}
        </div>
      </Spotlight.ActionsList>
      <div className={css.commandFoot}>
        <span>
          <kbd className={css.kbd}>Entrée</kbd> ouvrir
        </span>
        <span>
          <kbd className={css.kbd}>Échap</kbd> fermer
        </span>
      </div>
    </Spotlight.Root>
  );
}
