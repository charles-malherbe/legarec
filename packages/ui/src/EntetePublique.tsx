import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import css from './EntetePublique.module.css';
import { Marque } from './Marque';

export interface EntetePubliqueProps {
  /** The portal beside the logo (« Espace créancier »); none, the logo alone. */
  subtitle?: string;
  homeHref?: string;
  after?: ReactNode;
  children?: ReactNode;
  maxWidth?: string;
  /** `badgeLabel`: what the number counts, read aloud after it (« 2 en attente »); « non lus » by default. */
  nav?: { label: string; items: { href: string; label: string; badge?: number; badgeLabel?: string }[] };
}

/** Header of the creditors' and debtors' portals. */
export function EntetePublique({ subtitle, homeHref = '/', after, children, maxWidth = '1320px', nav }: EntetePubliqueProps) {
  return (
    <header className={css.root}>
      <div className={css.inner} style={{ maxWidth }}>
        <div className={css.row}>
          <div className={css.group}>
            <NavLink to={homeHref} className={css.brand}>
              <Marque subtitle={subtitle} />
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
                {!!item.badge && (
                  <span className={css.badge}>
                    {item.badge}
                    <span className={css.hidden}> {item.badgeLabel ?? `non lu${item.badge > 1 ? 's' : ''}`}</span>
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
        )}
      </div>
    </header>
  );
}
