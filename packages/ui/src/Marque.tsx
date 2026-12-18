import { Logo } from './Logo';
import css from './Marque.module.css';

export interface MarqueProps {
  /** The portal, beside the logo and apart from it (« Espace créancier »); none: the logo alone. */
  subtitle?: string;
  size?: 'md' | 'lg';
}

/**
 * The firm on the portals: the horizontal logo of the media kit, as the file (request of the user, 17/12/2026: the logo
 * is no longer set again in text). The name of a portal, when there is one, sits beside it, after a rule.
 */
export function Marque({ subtitle, size = 'md' }: MarqueProps) {
  return (
    <span className={css.root} data-size={size}>
      <Logo height={size === 'lg' ? 40 : 28} />
      {subtitle && <span className={css.portal}>{subtitle}</span>}
    </span>
  );
}
