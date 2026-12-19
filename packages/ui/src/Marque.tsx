import { Logo } from './Logo';
import css from './Marque.module.css';

export interface MarqueProps {
  /** The portal, beside the logo and apart from it (« Espace créancier »); none: the logo alone. */
  subtitle?: string;
  size?: 'md' | 'lg';
}

/**
 * The firm on the portals: the logo (adaptive icon and name of the firm, 19/12/2026), at the size of the place. The name
 * of a portal, when there is one, sits beside it, after a rule.
 */
export function Marque({ subtitle, size = 'md' }: MarqueProps) {
  return (
    <span className={css.root} data-size={size}>
      <Logo size={size} />
      {subtitle && <span className={css.portal}>{subtitle}</span>}
    </span>
  );
}
