import { companyName } from '@legarec/contracts';
import { Popover, PopoverContent, PopoverTrigger } from './shadcn/popover';
import { Button } from './shadcn/button';
import { createContext, use, useRef, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import { AffichageCompact } from './compact';
import { useEcranApplication, useRechercheDePage } from './EcranApplication';
import { Icone } from './Icone';
import { Onglets, type OngletItem } from './Onglets';
import { useShortcut } from './shortcuts';
import boutons from './Bouton.module.css';
import { Input, NativeSelect } from './shadcn/input';
import css from './Toolbar.module.css';
import selection from './Selection.module.css';

export interface ToolbarFilter {
  label: string;
  value: string;
  options: (string | { value: string; label: string })[];
  onChange: (value: string) => void;
}
export interface ToolbarProps {
  label?: string;
  tabs?: OngletItem[];
  tabsLabel?: string;
  placeholder?: string;
  filters?: ToolbarFilter[];
  views?: { label: string; selected: boolean; pick: () => void }[];
  period?: { label: string; prev: () => void; next: () => void; today: () => void; prevLabel?: string; nextLabel?: string };
  note?: string;
  noSearch?: boolean;
  digitKeys?: boolean;
  query?: string;
  onQuery?: (value: string) => void;
  /** Scope set by the « Créancier actif » switch of the sidebar. */
  scope?: { name: string; onReset?: () => void };
  children?: ReactNode;
  /** Laid out on the room it has, not on the screen (24/12/2026): beside a wide menu, the search takes its own line. */
  fluid?: boolean;
  /** The bar of the page itself: in the desktop application, it takes the buttons of the page and stays in sight. */
  main?: boolean;
}

/**
 * One search field in the espace, the one of the top bar (request of the user, 28/12/2026): under this context, no bar
 * draws a field of its own. The desktop application hands the words of a page to the search of its title bar
 * (`useRechercheDePage`); the web application has no such line, so its lists are narrowed by their tabs and filters
 * alone. The pages keep their words and `onQuery` for the desktop application.
 */
export const RechercheUnique = createContext(false);

/** Compact, from three filters on: behind one button, which counts those in use. */
const GROUPED_FROM = 3;

const optionsOf = (filter: ToolbarFilter) =>
  filter.options.map((option) => {
    const { value, label } = typeof option === 'string' ? { value: option, label: option } : option;
    return (
      <option key={value} value={value}>
        {label}
      </option>
    );
  });
/** Its first choice is the one that filters nothing. */
const inUse = ({ value, options: [first] }: ToolbarFilter) => first !== undefined && value !== (typeof first === 'string' ? first : first.value);

function GroupedFilters({ filters }: { filters: ToolbarFilter[] }) {
  const count = filters.filter(inUse).length;
  const name = count > 0 ? `Filtres (${count})` : 'Filtres';
  return (
    <Popover>
      {/* Its icon alone (02/01/2027), beside the number in use: a list cut short must be seen to be. */}
      <PopoverTrigger className={boutons.root} data-variant="secondary" data-size="md" data-icon-only={count === 0 || undefined} aria-label={name} title={name}>
        <Icone icon="filter" size={16} />
        <span aria-hidden data-icon-label>
          Filtres
        </span>
        {count > 0 && <span aria-hidden>{count}</span>}
      </PopoverTrigger>
      <PopoverContent portal={false} className={css.grouped} aria-label="Filtres" align="end" sideOffset={4} collisionPadding={8} style={{ zIndex: 300 }}>
        {filters.map((filter) => (
          <label key={filter.label} className={css.groupedFilter}>
            {filter.label}
            <NativeSelect
              value={filter.value}
              className={`${css.select} ${selection.selection} w-auto`}
              onChange={(event) => filter.onChange(event.currentTarget.value)}
            >
              {optionsOf(filter)}
            </NativeSelect>
          </label>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** The words a page is filtered by, once typed in the search of the window, and the cross that forgets them. */
export function FiltreActif({ query, onClear }: { query: string; onClear: () => void }) {
  if (!query.trim()) return null;
  return (
    <span className={css.scope} data-reset>
      Recherche : <strong>{query.trim()}</strong>
      <Bouton label="Effacer la recherche" icon="x" iconOnly variant="ghost" size="xs" onPress={onClear} />
    </span>
  );
}

export function Toolbar({
  label = 'Filtres',
  tabs = [],
  tabsLabel = 'Filtrer',
  placeholder = 'Rechercher…',
  filters = [],
  views = [],
  period,
  note,
  noSearch,
  digitKeys = true,
  query = '',
  onQuery,
  scope,
  children,
  fluid,
  main,
}: ToolbarProps) {
  const { setBar, setFigures } = useEcranApplication() ?? {};
  // In the desktop application, the words are typed in the search of the title bar: no field here.
  const handed = useRechercheDePage(!noSearch && onQuery ? { label, query, onQuery } : null);
  const single = use(RechercheUnique);
  const field = !noSearch && !handed && !single;
  const kept = handed && !!query.trim();
  const input = useRef<HTMLInputElement>(null);
  const compact = use(AffichageCompact);
  const grouped = compact && filters.length >= GROUPED_FROM;
  useShortcut((event) => {
    if (event.key.toLowerCase() === 'f' && input.current) {
      event.preventDefault();
      input.current.focus();
      return;
    }
    const digit = /^Digit([1-9])$/.exec(event.code);
    const tab = digit && !event.shiftKey && digitKeys ? tabs[Number(digit[1]) - 1] : undefined;
    if (tab) {
      event.preventDefault();
      tab.pick();
    }
  });
  const bar = (
    <div role="toolbar" aria-label={label} className={css.root} data-compact={compact || undefined}>
      {period && (
        <div className={css.group}>
          <Bouton variant="secondary" icon="chevron-left" iconOnly label={period.prevLabel ?? 'Période précédente'} onPress={period.prev} />
          <span aria-live="polite" className={css.period}>
            {period.label}
          </span>
          <Bouton variant="secondary" icon="chevron-right" iconOnly label={period.nextLabel ?? 'Période suivante'} onPress={period.next} />
          <Bouton variant="secondary" label="Aujourd'hui" onPress={period.today} />
        </div>
      )}
      {tabs.length > 0 && (
        <Onglets items={tabs.map((tab, index) => ({ ...tab, tip: digitKeys && index < 9 ? `Raccourci : ${index + 1}` : undefined }))} label={tabsLabel} />
      )}
      {handed && <FiltreActif query={query} onClear={() => onQuery?.('')} />}
      {field && (
        <label className={css.search}>
          <Icone icon="search" size={16} />
          <span className={css.hidden}>{placeholder.replace(/…$/, '')}</span>
          <Input
            bare
            ref={input}
            type="search"
            value={query}
            placeholder={placeholder}
            className={css.input}
            onChange={(event) => onQuery?.(event.currentTarget.value)}
          />
          <kbd className={css.kbd}>F</kbd>
        </label>
      )}
      {children}
      <div className={css.right}>
        {
          /* No pill while every creditor is shown (27/12/2026): the menu says it, and the filters gain its room. */ scope?.onReset && (
            <span className={css.scope} title="Périmètre défini par le sélecteur « Créancier actif » du menu latéral" data-reset>
              Créancier : <strong>{companyName(scope.name)}</strong>
              <Bouton label="Revenir à tous les créanciers" icon="x" iconOnly variant="ghost" size="xs" onPress={scope.onReset} />
            </span>
          )
        }
        {grouped && <GroupedFilters filters={filters} />}
        {(grouped ? [] : filters).map((filter) => (
          <NativeSelect
            key={filter.label}
            aria-label={filter.label}
            value={filter.value}
            className={`${css.select} ${selection.selection} w-auto`}
            onChange={(event) => filter.onChange(event.currentTarget.value)}
          >
            {optionsOf(filter)}
          </NativeSelect>
        ))}
        {note && <span className={css.note}>{note}</span>}
        {views.length > 0 && (
          <div role="group" aria-label="Affichage" className={css.views}>
            {views.map((view) => (
              <Button variant="bare" key={view.label} aria-pressed={view.selected} className={css.view} onClick={view.pick}>
                {view.label}
              </Button>
            ))}
          </div>
        )}
      </div>
      {main && setBar && <div ref={setBar} className={css.pageActions} />}
    </div>
  );
  // A bar that held its search field alone draws nothing once the field is the one of the top bar.
  const slots = main && (!!setBar || !!setFigures);
  if (!field && !kept && !slots && !period && tabs.length === 0 && !children && !scope?.onReset && filters.length === 0 && !note && views.length === 0)
    return null;
  if (main && setFigures)
    return (
      <>
        <div className={css.main}>{bar}</div>
        <div ref={setFigures} className={css.pageFigures} />
      </>
    );
  return fluid ? <div className={css.fluid}>{bar}</div> : bar;
}
