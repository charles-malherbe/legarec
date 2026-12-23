import css from './Logo.module.css';
import { ARROWS, OUTLINE, SHIELD } from './marque/embleme';

export type LogoSize = 'sm' | 'md' | 'lg';

export interface LogoProps {
  /** sm: mobile bar; md: menu and headers; lg: sign-in and lock screens. The name sets the size, the emblem follows it. */
  size?: LogoSize;
  /** Name read by screen readers; empty when the link or the heading that holds the logo already names the firm. */
  label?: string;
  /** The emblem alone, where there is no room for the name (folded menu); `label` still names it. */
  iconOnly?: boolean;
}

/**
 * The logo of the firm on the portals (requests of the user, 19/12/2026): the emblem of the media kit, drawn from its
 * paths with its colours (white outline of the negative on navy or in dark mode), then the name of the firm written as
 * text in Poppins Bold, at a size suited to the place; the emblem is sized on the name, in the proportions of the kit.
 * Marine name on a light background, white on navy (data-dark) or in dark mode.
 */
// The box of the emblem's ink, outline of the negative included, in the units of the kit's logos.
const VIEW_BOX = '86 83 434 500';

/** The emblem alone, drawn: shared with `Embleme`. */
export function DessinEmbleme() {
  return (
    <svg data-logo className={css.emblem} viewBox={VIEW_BOX} aria-hidden focusable="false">
      <path className={css.outline} d={OUTLINE} transform="translate(-15 -15)" />
      <path className={css.shield} d={SHIELD} fillRule="evenodd" />
      <path className={css.arrows} d={ARROWS} fillRule="evenodd" />
    </svg>
  );
}

export function Logo({ size = 'md', label = 'Legarec, cabinet de recouvrement', iconOnly = false }: LogoProps) {
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <span className={css.root} data-size={size} {...a11y}>
      <DessinEmbleme />
      {!iconOnly && (
        <span className={css.name} aria-hidden>
          Legarec
        </span>
      )}
    </span>
  );
}
