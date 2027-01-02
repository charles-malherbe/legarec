import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import css from './EntetePublique.module.css';
import { Marque } from './Marque';
import { NonLus, type NonLusProps } from './NonLus';

export interface EntetePubliqueProps {
  /** The portal beside the logo (« Espace créancier »); none, the logo alone. */
  subtitle?: string;
  homeHref?: string;
  after?: ReactNode;
  children?: ReactNode;
  maxWidth?: string;
  /**
   * `badgeLabel`: what the number counts, read aloud after it (« 2 en attente »); « non lus » by default. `badgeTone`: as
   * in the menu of the espace, `new` (by default) for what has just come, `action` for what waits for the visitor.
   */
  nav?: { label: string; items: { href: string; label: string; badge?: number; badgeLabel?: string; badgeTone?: NonLusProps['tone'] }[] };
}

/** Header of the creditors' and debtors' portals. */
export function EntetePublique({ subtitle, homeHref = '/', after, children, maxWidth = '1320px', nav }: EntetePubliqueProps) {
  return (
    <header className={css.root}>
      <div className={css.inner} style={{ maxWidth }}>
        <div className={css.row}>
          <div className={css.group}>
            <NavLink to={homeHref} className={css.brand}>
              <Marque size="lg" subtitle={subtitle} />
            </NavLink>
            {after}
          </div>
          <div className={css.tools}>{children}</div>
        </div>
        {nav && (
          <nav aria-label={nav.label} className={css.nav}>
            {nav.items.map((item) => (
              <NavLink key={item.href} to={item.href} end className={css.tab}>
                {item.label}
                {/* The pill of the espace (28/12/2026, request of the user): pastel, the same on the three portals. */}
                <NonLus count={item.badge} label={item.badgeLabel ?? `non lu${(item.badge ?? 0) > 1 ? 's' : ''}`} tone={item.badgeTone} />
              </NavLink>
            ))}
          </nav>
        )}
      </div>
    </header>
  );
}
