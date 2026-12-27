import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link } from 'react-router';
import { Icone } from './Icone';
import { NonLus, unreadText } from './NonLus';
import { CreditorSwitcher, type SidebarItem, type SidebarProps } from './Sidebar';
import { Button } from './shadcn/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './shadcn/tooltip';
import css from './MenuBureau.module.css';

export interface MenuBureauProps extends Omit<SidebarProps, 'collapsed' | 'onCollapsed'> {
  /** Reduced to its icons; the button that folds it stands in the title bar. */
  folded: boolean;
  /** Unfolded over the page, in a window too narrow for both: a choice, Échap or a click elsewhere folds it again. */
  over?: boolean;
  onLeave?: () => void;
}

/**
 * The menu of the desktop application (26/12/2026, request of the user): the entries of the portal, in the same order and
 * with the same words, as the side bar of a software. Never a drawer: narrow, it is reduced to its icons. The arrows, Home
 * and End go from an entry to the next.
 */
export function MenuBureau({
  active,
  groups,
  footer,
  creditors,
  creditorId,
  creditorsHref,
  onCreditor,
  closedGroups = [],
  onClosedGroups,
  folded,
  over = false,
  onLeave,
}: MenuBureauProps) {
  const id = useId();
  const nav = useRef<HTMLElement>(null);
  const holderOf = (href: string) => groups.find((group) => group.items.some((entry) => entry.href === href))?.id;
  // The group of the current page opens on arrival: the menu always shows where one is.
  const [closed, setClosed] = useState(() => closedGroups.filter((group) => group !== holderOf(active)));
  const [arrivedAt, setArrivedAt] = useState(active);
  if (arrivedAt !== active) {
    setArrivedAt(active);
    const holder = holderOf(active);
    if (holder && closed.includes(holder)) setClosed(closed.filter((group) => group !== holder));
  }
  const leave = useRef(onLeave);
  useEffect(() => {
    leave.current = onLeave;
  });
  useEffect(() => {
    if (!over) return;
    nav.current?.querySelector<HTMLElement>('a[aria-current], a')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) leave.current?.();
    };
    const away = (event: PointerEvent) => {
      // The button of the title bar folds it by itself.
      const at = event.target as Element;
      if (!nav.current?.contains(at) && !at.closest?.('[data-menu-button]')) leave.current?.();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', away);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', away);
    };
  }, [over]);

  const move = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const entries = [...event.currentTarget.querySelectorAll<HTMLElement>('a, button')].filter((entry) => !entry.closest('[hidden]'));
    const at = entries.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: entries.length - 1 }[event.key];
    if (at < 0 || next === undefined) return;
    event.preventDefault();
    entries[Math.max(0, Math.min(entries.length - 1, next))]?.focus();
  };
  const toggle = (group: string) => {
    const next = closed.includes(group) ? closed.filter((other) => other !== group) : [...closed, group];
    setClosed(next);
    onClosedGroups?.(next);
  };

  const item = (entry: SidebarItem) => {
    const on = entry.href === active;
    const count = entry.count ?? 0;
    const tone = entry.countTone === 'plain' ? undefined : entry.countTone;
    const name = `${entry.label}${entry.soon ? ', bientôt disponible' : ''}`;
    const link = (
      <Link
        to={entry.href}
        className={css.link}
        aria-current={on ? 'page' : undefined}
        data-soon={entry.soon || undefined}
        aria-label={folded ? `${name}${count ? `, ${count} ${entry.countLabel ?? ''}` : ''}` : undefined}
        onClick={over ? onLeave : undefined}
      >
        <span className={css.icon}>
          <Icone icon={entry.icon} size={18} />
          {/* Folded, the number stays over the corner of the icon: the link says it. */}
          {folded && count > 0 && tone && (
            <span aria-hidden>
              <NonLus count={count} tone={tone} corner />
            </span>
          )}
        </span>
        {!folded && <span className={css.label}>{entry.label}</span>}
        {!folded && entry.soon && (
          <span className={css.soon}>
            Bientôt<span className={css.hidden}> disponible</span>
          </span>
        )}
        {!folded &&
          count > 0 &&
          (tone ? (
            <NonLus count={count} label={entry.countLabel} tone={tone} />
          ) : (
            <span className={css.figure}>
              {unreadText(count)}
              <span className={css.hidden}> {entry.countLabel}</span>
            </span>
          ))}
      </Link>
    );
    return (
      <li key={entry.href}>
        {folded ? (
          <Tooltip>
            <TooltipTrigger asChild>{link}</TooltipTrigger>
            <TooltipContent side="right" align="center">
              {name}
            </TooltipContent>
          </Tooltip>
        ) : (
          link
        )}
      </li>
    );
  };
  // The rows share the height of the window, so that nothing scrolls on a small screen; a closed group counts too.
  const rows = groups.reduce((sum, group) => sum + group.items.length + (group.label ? 1 : 0), 0);
  return (
    <TooltipProvider>
      <div className={css.root} data-over={over || undefined}>
        <nav
          ref={nav}
          aria-label="Navigation principale"
          className={css.nav}
          data-folded={folded || undefined}
          style={{ '--rows': rows } as CSSProperties}
          onKeyDown={move}
        >
          <div className={css.groups}>
            {groups.map((group) => {
              // Folded, every icon is there, whatever was closed.
              const open = folded || !group.label || !closed.includes(group.id);
              const holds = !open && group.id === holderOf(active);
              return (
                <div key={group.id} className={css.group} data-named={group.label ? '' : undefined}>
                  {group.label && !folded && (
                    <Button
                      variant="bare"
                      className={css.title}
                      aria-current={holds || undefined}
                      aria-expanded={open}
                      aria-controls={`${id}${group.id}`}
                      onClick={() => toggle(group.id)}
                    >
                      {group.label}
                      <Icone icon="chevron-down" size={14} />
                    </Button>
                  )}
                  <ul id={`${id}${group.id}`} aria-label={group.label} hidden={!open}>
                    {group.items.map(item)}
                  </ul>
                </div>
              );
            })}
          </div>
          <ul className={css.foot}>{footer.map(item)}</ul>
        </nav>
        <div className={css.creditor} data-folded={folded || undefined}>
          <CreditorSwitcher up creditors={creditors} creditorId={creditorId} creditorsHref={creditorsHref} expanded={!folded} onCreditor={onCreditor} />
        </div>
      </div>
    </TooltipProvider>
  );
}
