import { companyName, sirenText } from '@legarec/contracts';
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link } from 'react-router';
import { useFocusTrap } from './hooks';
import { Input } from './shadcn/input';
import { Button } from './shadcn/button';
import { Logo } from './Logo';
import { Icone } from './Icone';
import type { IconName } from './icons';
import { NonLus, unreadText } from './NonLus';
import { Identifiant } from './Identifiant';
import {
  Sidebar as SidebarPanel,
  SidebarContent,
  SidebarFooter,
  SidebarGroup as SidebarSection,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
} from './shadcn/sidebar';
import css from './Sidebar.module.css';

export interface SidebarItem {
  href: string;
  label: string;
  icon: IconName;
  count?: number;
  /** `action`: it waits for someone of the firm, in gold; `new`: it has just come, in blue; `plain` (by default): a figure, no more. */
  countTone?: 'action' | 'new' | 'plain';
  countLabel?: string;
  /** A page not finished yet: greyed with « Bientôt », still a link to it (DECISIONS.md, 28/11/2026). */
  soon?: boolean;
}
export interface SidebarGroup {
  id: string;
  /** Without a name, the group stands at the top and never closes. */
  label?: string;
  items: SidebarItem[];
}
export interface SidebarCreditor {
  id: string;
  name: string;
  initials: string;
  siren?: string;
  count: number;
}
export interface SidebarProps {
  active: string;
  groups: SidebarGroup[];
  footer: SidebarItem[];
  creditors: SidebarCreditor[];
  creditorId: string;
  creditorsHref: string;
  onCreditor: (id: string) => void;
  /** Reduced to its icons when the page opens; told when the person changes it, to remember it. */
  collapsed?: boolean;
  onCollapsed?: (collapsed: boolean) => void;
  /** The groups closed when the page opens; told when the person changes them, to remember them. */
  closedGroups?: string[];
  onClosedGroups?: (ids: string[]) => void;
}

/** Beyond this number of entries, the creditor switcher offers a search field. */
const SEARCH_FROM = 8;
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The menu of the portal, built on the « Sidebar » of shadcn/ui (20/12/2026). */
export function Sidebar({
  active,
  groups,
  footer,
  creditors,
  creditorId,
  creditorsHref,
  onCreditor,
  collapsed: collapsedAtFirst = false,
  onCollapsed,
  closedGroups = [],
  onClosedGroups,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(collapsedAtFirst);
  const [drawer, setDrawer] = useState(false);
  const holderOf = (href: string) => groups.find((group) => group.items.some((entry) => entry.href === href))?.id;
  // The group of the current page opens on arrival: the menu always shows where one is (DECISIONS.md, 28/11/2026).
  const [closed, setClosed] = useState(() => closedGroups.filter((id) => id !== holderOf(active)));
  const [arrivedAt, setArrivedAt] = useState(active);
  if (arrivedAt !== active) {
    setArrivedAt(active);
    const holder = holderOf(active);
    if (holder && closed.includes(holder)) setClosed(closed.filter((id) => id !== holder));
  }
  const root = useRef<HTMLDivElement>(null);
  const burger = useRef<HTMLButtonElement>(null);
  // Open, the drawer keeps the focus, as a window does.
  const trap = useFocusTrap(drawer);
  const expanded = !collapsed || drawer;

  useEffect(() => {
    if (!drawer) return;
    // The page behind the drawer is out of reach, for the keyboard as for a screen reader.
    const own = root.current;
    const behind = [...(own?.parentElement?.children ?? [])].filter((element) => element !== own && !element.hasAttribute('inert'));
    for (const element of behind) element.setAttribute('inert', '');
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setDrawer(false);
      burger.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      for (const element of behind) element.removeAttribute('inert');
      document.removeEventListener('keydown', onKey);
    };
  }, [drawer]);

  const toggleCollapsed = () => {
    setCollapsed(!collapsed);
    onCollapsed?.(!collapsed);
  };
  const toggleGroup = (id: string, open: boolean) => {
    const next = open ? [...closed, id] : closed.filter((other) => other !== id);
    setClosed(next);
    onClosedGroups?.(next);
  };

  const item = (entry: SidebarItem) => {
    const on = entry.href === active;
    const has = !!entry.count;
    const tone = entry.countTone === 'plain' ? undefined : entry.countTone;
    const name = `${entry.label}${entry.soon ? ', bientôt disponible' : ''}`;
    return (
      <SidebarMenuItem key={entry.href}>
        {/* Folded, the bubble says the number too: the pill alone does not say of what (27/12/2026). */}
        <SidebarMenuButton asChild isActive={on} tooltip={has ? `${name} · ${unreadText(entry.count ?? 0)} ${entry.countLabel ?? ''}`.trim() : name}>
          <Link
            to={entry.href}
            aria-current={on ? 'page' : undefined}
            data-soon={entry.soon || undefined}
            aria-label={expanded ? undefined : `${name}${has ? `, ${entry.count} ${entry.countLabel ?? ''}` : ''}`}
            onClick={() => setDrawer(false)}
          >
            <Icone icon={entry.icon} size={18} />
            {expanded && <span className={css.linkLabel}>{entry.label}</span>}
            {expanded && entry.soon && (
              <span className={css.soon}>
                Bientôt<span className={css.hidden}> disponible</span>
              </span>
            )}
            {expanded && has && (
              <SidebarMenuBadge tone={tone}>
                {tone ? <NonLus count={entry.count} label={entry.countLabel} tone={tone} /> : unreadText(entry.count ?? 0)}
                {!tone && <span className={css.hidden}> {entry.countLabel}</span>}
              </SidebarMenuBadge>
            )}
            {/* Folded, the number stays, over the corner of the icon (26/12/2026): the link says it. */}
            {!expanded && has && tone && (
              <span aria-hidden className={css.corner}>
                <NonLus count={entry.count} tone={tone} corner />
              </span>
            )}
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  };

  const current = creditors.find((creditor) => creditor.id === creditorId) ?? creditors[0];
  // What the menu holds, in rows of a link (a title and the gap above it take one): its styles share the height of the screen between
  // them, so that nothing scrolls. A closed group counts too: opening one moves nothing else.
  const rows = groups.reduce((sum, group) => sum + group.items.length + (group.label ? 1 : 0), 0);
  const switcher = current && (
    <CreditorSwitcher creditors={creditors} creditorId={creditorId} creditorsHref={creditorsHref} expanded={expanded} onCreditor={onCreditor} />
  );
  return (
    <SidebarProvider open={!collapsed} onOpenChange={toggleCollapsed} openMobile={drawer} onOpenMobileChange={setDrawer}>
      <div ref={root} className={css.root}>
        <section aria-label="Menu et créancier actif" className={css.mobile}>
          <Button variant="bare" ref={burger} className={css.burger} aria-label="Ouvrir le menu" aria-expanded={drawer} onClick={() => setDrawer(true)}>
            <Icone icon="menu" size={18} />
          </Button>
          <Link to="/" className={css.brand}>
            <Logo size="sm" label="Legarec, retour au tableau de bord" />
          </Link>
          <span className={css.mobileScope}>{companyName(current?.name)}</span>
        </section>
        {drawer && <div className={css.backdrop} onClick={() => setDrawer(false)} aria-hidden />}
        <SidebarPanel ref={trap} aria-label="Navigation principale" className={css.nav} style={{ '--rows': rows } as CSSProperties}>
          <SidebarHeader>
            <div className={css.head}>
              <Link to="/" className={css.brand} aria-label={expanded ? undefined : 'Legarec, retour au tableau de bord'}>
                {/* The emblem and the name of the firm (19/12/2026); folded, the emblem alone. */}
                {expanded ? (
                  <>
                    <Logo />
                    <span className={css.hidden}>, retour au tableau de bord</span>
                  </>
                ) : (
                  <Logo iconOnly label="" />
                )}
              </Link>
              <Button
                variant="bare"

                className={css.close}
                aria-label="Fermer le menu"
                onClick={() => {
                  setDrawer(false);
                  burger.current?.focus();
                }}
              >
                <Icone icon="x" size={18} />
              </Button>
            </div>
            {switcher}
          </SidebarHeader>
          {/* Only the groups scroll: the head, the creditor and the footer stay in view (DECISIONS.md, 28/11/2026). */}
          <SidebarContent className={css.groups}>
            {groups.map((group) => {
              // Folded, the menu shows every icon, whatever was closed.
              const open = !expanded || !group.label || !closed.includes(group.id);
              // Closed, a group still says what waits in it (27/12/2026).
              const waiting = open ? [] : group.items.filter((entry) => entry.count && entry.countTone && entry.countTone !== 'plain');
              const count = waiting.reduce((sum, entry) => sum + (entry.count ?? 0), 0);
              return (
                <SidebarSection key={group.id} open={open} onOpenChange={() => toggleGroup(group.id, open)}>
                  {!group.label ? null : expanded ? (
                    <SidebarGroupLabel>
                      {group.label}
                      {count > 0 && (
                        <span className={css.waiting}>
                          <NonLus count={count} label="en attente" tone={waiting.some((entry) => entry.countTone === 'action') ? 'action' : 'new'} />
                        </span>
                      )}
                      <Icone icon="chevron-right" size={14} />
                    </SidebarGroupLabel>
                  ) : (
                    <SidebarSeparator />
                  )}
                  <SidebarGroupContent>
                    <SidebarMenu>{group.items.map(item)}</SidebarMenu>
                  </SidebarGroupContent>
                </SidebarSection>
              );
            })}
          </SidebarContent>
          {/* One row: « Paramètres », then the button that folds the menu (23/12/2026); one above the other once folded. */}
          <SidebarFooter>
            <SidebarMenu className={css.foot}>
              {footer.map(item)}
              <SidebarMenuItem className={css.collapse}>
                <SidebarMenuButton
                  type="button"
                  tooltip="Agrandir le menu"
                  aria-label={collapsed ? 'Agrandir le menu' : 'Réduire le menu'}
                  title={collapsed ? undefined : 'Réduire le menu'}
                  onClick={toggleCollapsed}
                >
                  <Icone icon={collapsed ? 'sidebar-expand' : 'sidebar-collapse'} />
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>
          <SidebarRail className={css.rail} />
        </SidebarPanel>
      </div>
    </SidebarProvider>
  );
}

interface SwitcherProps {
  creditors: SidebarCreditor[];
  creditorId: string;
  creditorsHref: string;
  expanded: boolean;
  onCreditor: (id: string) => void;
  /** At the foot of the menu of the desktop application: a lower button, whose list opens above it. */
  up?: boolean;
}

/**
 * « Créancier actif »: a list in a popup, as a select. The arrows, Home, End and the first letters move in it; Enter
 * chooses; Escape, a click or the focus elsewhere close it, Escape giving the focus back to the button. Beyond
 * SEARCH_FROM entries, a search field leads (DECISIONS.md, 28/11/2026).
 */
export function CreditorSwitcher({ creditors, creditorId, creditorsHref, expanded, onCreditor, up = false }: SwitcherProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [wasExpanded, setWasExpanded] = useState(expanded);
  if (wasExpanded !== expanded) {
    setWasExpanded(expanded);
    setOpen(false);
  }
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();
  const current = creditors.find((creditor) => creditor.id === creditorId) ?? creditors[0];
  const isAll = current?.id === 'all';
  const searchable = creditors.length > SEARCH_FROM;
  const wanted = fold(query.trim());
  const shown = wanted ? creditors.filter((creditor) => fold(`${creditor.name} ${creditor.siren ?? ''}`).includes(wanted)) : creditors;

  const options = () => [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
  const close = (refocus: boolean) => {
    setOpen(false);
    setQuery('');
    if (refocus) button.current?.focus();
  };
  const choose = (id: string) => {
    onCreditor(id);
    close(true);
  };

  useEffect(() => {
    if (!open) return;
    // Opened, the focus goes to the search field, or to the creditor shown.
    const all = [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    if (search.current) search.current.focus();
    else (all.find((option) => option.getAttribute('aria-selected') === 'true') ?? all[0])?.focus();
    const away = (event: PointerEvent) => {
      if (box.current?.contains(event.target as Node)) return;
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const move = (event: ReactKeyboardEvent<HTMLUListElement>) => {
    const all = options();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => all[Math.max(0, Math.min(all.length - 1, index))]?.focus();
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp' && at <= 0 && search.current) search.current.focus();
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(all.length - 1);
    else if (event.key === 'Enter' || event.key === ' ') {
      const id = all[at]?.dataset.id;
      if (id) choose(id);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // The first letters typed lead to the next creditor whose name starts with them.
      const now = Date.now();
      const text = (now - typed.current.at < 700 ? typed.current.text : '') + fold(event.key);
      typed.current = { text, at: now };
      const from = text.length > 1 ? at : at + 1;
      const next = all.map((_, offset) => (from + offset) % all.length).find((index) => fold(all[index]?.dataset.name ?? '').startsWith(text));
      if (next !== undefined) go(next);
    } else return;
    event.preventDefault();
  };

  if (!current) return null;
  return (
    <div
      ref={box}
      className={css.switcher}
      data-up={up || undefined}
      data-folded={(up && !expanded) || undefined}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        // Only the list closes, not the drawer around it.
        event.stopPropagation();
        close(true);
      }}
      onBlur={(event) => {
        if (open && event.relatedTarget && !box.current?.contains(event.relatedTarget)) close(false);
      }}
    >
      <Button
        variant="bare"
        ref={button}
        className={css.switch}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-label={expanded ? undefined : `Créancier ${companyName(current.name)}, changer de créancier`}
        title={expanded ? undefined : `Créancier : ${companyName(current.name)}`}
        onClick={() => (open ? close(false) : setOpen(true))}
        onKeyDown={(event) => {
          if (open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        <span className={css.badge} data-all={isAll || undefined}>
          {isAll ? <Icone icon="layers" size={18} /> : current.initials}
        </span>
        {expanded && (
          <>
            <span className={css.switchText}>
              <span className={css.caption}>
                {isAll ? (
                  'Créancier actif'
                ) : (
                  <>
                    SIREN <Identifiant value={sirenText(current.siren)} />
                  </>
                )}
              </span>
              <span className={css.switchName}>
                {companyName(current.name)}
                <span className={css.hidden}>, changer de créancier</span>
              </span>
            </span>
            <Icone icon="selector" size={16} color="var(--text-3)" />
          </>
        )}
      </Button>
      {open && (
        <div className={css.menu}>
          <span className={css.menuTitle}>Afficher les données de</span>
          {searchable && (
            <Input
              bare
              ref={search}
              type="search"
              className={css.search}
              placeholder="Rechercher un créancier"
              aria-label="Rechercher un créancier"
              aria-controls={listId}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  options()[0]?.focus();
                }
                if (event.key === 'Enter' && shown[0]) {
                  event.preventDefault();
                  choose(shown[0].id);
                }
              }}
            />
          )}
          <ul ref={list} id={listId} role="listbox" aria-label="Créanciers" className={css.options} data-long={searchable || undefined} onKeyDown={move}>
            {shown.map((creditor) => (
              <li
                key={creditor.id}
                role="option"
                aria-selected={creditor.id === creditorId}
                tabIndex={-1}
                data-id={creditor.id}
                data-name={creditor.name}
                className={css.option}
                onClick={() => choose(creditor.id)}
              >
                <span className={css.optionBadge} data-all={creditor.id === 'all' || undefined}>
                  {creditor.id === 'all' ? '∗' : creditor.initials}
                </span>
                <span className={css.optionText}>
                  <span>{companyName(creditor.name)}</span>
                  {creditor.siren && (
                    <span className={css.caption}>
                      SIREN <Identifiant value={sirenText(creditor.siren)} />
                    </span>
                  )}
                </span>
                <span className={css.caption}>{creditor.count}</span>
                <span className={css.tick}>{creditor.id === creditorId && <Icone icon="check" size={16} stroke={2.5} color="var(--marine-text)" />}</span>
              </li>
            ))}
          </ul>
          {shown.length === 0 && (
            <p className={css.none} role="status">
              Aucun créancier ne correspond à « {query.trim()} ».
            </p>
          )}
          <Link to={creditorsHref} className={css.manage} onClick={() => close(false)}>
            Ajouter ou gérer les créanciers
          </Link>
        </div>
      )}
    </div>
  );
}
