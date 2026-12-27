import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Icone } from './Icone';
import type { IconName } from './icons';
import layout from './layout.module.css';
import { UnstyledButton } from './shadcn/unstyled-button';
import css from './VoletSections.module.css';

export interface SectionDuVolet {
  label: string;
  icon?: IconName;
  current?: boolean;
  /** A page of the application, or what a click does. */
  href?: string;
  onPress?: () => void;
  /** Something there waits for somebody: a dot, with these words. */
  notice?: string;
  /** How many things it holds. */
  count?: number;
}
export interface GroupeDuVolet {
  title?: string;
  items: SectionDuVolet[];
}

export interface VoletSectionsProps {
  /** Names the column: « Sections du compte ». */
  label: string;
  groups: GroupeDuVolet[];
  /** Above the sections: a search field. */
  top?: ReactNode;
  /** What is shown: another value starts again from the top. */
  shown: string;
  children: ReactNode;
}

/**
 * The sections of a page in a column of the desktop application, as in the settings of Windows or macOS (27/12/2026): one
 * click from any of them to another, the content beside them with its own scroll. In a narrow window, their icons alone
 * when each has one.
 */
export function VoletSections({ label, groups, top, shown, children }: VoletSectionsProps) {
  const content = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLElement>(null);
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
    column.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' });
  }, [shown]);
  const icons = groups.every((group) => group.items.every((item) => item.icon));
  return (
    <div data-panes="any" className={css.window}>
      <div className={css.panes} data-icons={icons || undefined}>
        <nav ref={column} aria-label={label} className={`${layout.card} ${css.column}`}>
          {top && <div className={css.top}>{top}</div>}
          {groups.map((group, at) => (
            <div key={group.title ?? at} role={group.title ? 'group' : undefined} aria-label={group.title} className={css.group}>
              {group.title && (
                <span aria-hidden className={css.title}>
                  {group.title}
                </span>
              )}
              {group.items.map((item) => {
                const line = (
                  <>
                    {item.icon && <Icone icon={item.icon} size={16} />}
                    <span className={css.name}>{item.label}</span>
                    {item.count !== undefined && <span className={css.count}>{item.count}</span>}
                    {item.notice && <span role="img" aria-label={item.notice} title={item.notice} className={css.notice} />}
                  </>
                );
                const shared = { className: css.item, title: item.label, 'aria-current': item.current ? ('page' as const) : undefined };
                return item.href ? (
                  <Link key={item.label} to={item.href} {...shared}>
                    {line}
                  </Link>
                ) : (
                  <UnstyledButton key={item.label} onClick={item.onPress} {...shared}>
                    {line}
                  </UnstyledButton>
                );
              })}
            </div>
          ))}
        </nav>
        <div ref={content} className={css.content}>
          {children}
        </div>
      </div>
    </div>
  );
}
