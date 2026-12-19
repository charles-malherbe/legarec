import css from './Logo.module.css';
import icon from './marque/icon-maskable-512.png';

export type LogoSize = 'sm' | 'md' | 'lg';

export interface LogoProps {
  /** sm: mobile bar; md: menu and headers; lg: sign-in and lock screens. The name sets the size, the icon follows it. */
  size?: LogoSize;
  /** Name read by screen readers; empty when the link or the heading that holds the logo already names the firm. */
  label?: string;
  /** The icon alone, where there is no room for the name (folded menu); `label` still names it. */
  iconOnly?: boolean;
}

/**
 * The logo of the firm on the portals (request of the user, 19/12/2026, which replaces the emblem and name drawn on
 * 18/12/2026): the adaptive icon of the media kit (`icon-maskable-512.png`, the emblem on a night-blue square, the
 * icon each portal serves and the media kit offers), with corners like the shapes a phone cuts it into, then the name of
 * the firm in Poppins Bold, written at a size suited to the place; the icon is sized on the name.
 * Marine name on a light background, white on navy (data-dark) or in dark mode.
 */
export function Logo({ size = 'md', label = 'Legarec, cabinet de recouvrement', iconOnly = false }: LogoProps) {
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <span className={css.root} data-size={size} {...a11y}>
      <img data-logo className={css.icon} src={icon} alt="" aria-hidden draggable={false} />
      {!iconOnly && (
        <span className={css.name} aria-hidden>
          Legarec
        </span>
      )}
    </span>
  );
}
