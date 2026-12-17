import css from './Logo.module.css';

export interface LogoProps {
  /** Height in pixels; the width follows the file (about 3.15 times the height). */
  height?: number;
  /** Name read by screen readers; empty when the link or the heading that holds the logo already names the firm. */
  label?: string;
}

/**
 * The horizontal logo of the firm's media kit (14/12/2026, second version), as the file: the shield, « LEGAREC » and
 * « CABINET DE RECOUVREMENT » are never set again in the text of the page (request of the user, 17/12/2026, which
 * replaces the logo recomposed of 27/11/2026). Colour on a light background, negative on navy (data-dark) or in dark mode.
 */
export function Logo({ height = 36, label = 'Legarec, cabinet de recouvrement' }: LogoProps) {
  const size = { height, width: Math.round(height * 3.15) };
  return label ? <span role="img" aria-label={label} className={css.root} style={size} /> : <span aria-hidden className={css.root} style={size} />;
}
