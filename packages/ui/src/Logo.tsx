import css from './Logo.module.css';
import { ARROWS, OUTLINE, SHIELD } from './marque/embleme';

export interface LogoProps {
  /** Height in pixels, that of the shield; the width follows (about 3.7 times the height). */
  height?: number;
  /** Name read by screen readers; empty when the link or the heading that holds the logo already names the firm. */
  label?: string;
}

/**
 * The horizontal logo of the firm, set again on the portals (request of the user, 18/12/2026, which replaces the file of
 * 17/12/2026): the emblem of the media kit, then « LEGAREC » written in Poppins Bold, with the size, tracking and colour
 * of the kit; no rule and no slogan (requests of the user, 18/12/2026). Emblem paths and name are in the units of the colour
 * logo of the kit (2103 × 668), but the box is the ink's (the height is the shield's, outline included); the name, 269.23
 * units high, starts half a capital after the shield and its capitals are centred on it (97 to 571).
 * Colour on a light background, negative on navy (data-dark) or in dark mode.
 */
// The box of the ink (outline of the negative included), not the kit's canvas: the logo lines up with what is beside it
// and its height is the shield's. The name starts half a capital after the shield (the kit's gap held its rule).
const X = 86;
const Y = 83;
const W = 1858;
const H = 500;
const NAME_X = 588;

export function Logo({ height = 28, label = 'Legarec, cabinet de recouvrement' }: LogoProps) {
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <svg data-logo className={css.root} viewBox={`${X} ${Y} ${W} ${H}`} height={height} width={Math.round((height * W) / H)} focusable="false" {...a11y}>
      <path className={css.outline} d={OUTLINE} transform="translate(-15 -15)" />
      <path className={css.shield} d={SHIELD} fillRule="evenodd" />
      <path className={css.arrows} d={ARROWS} fillRule="evenodd" />
      <text className={css.name} x={NAME_X} y="429">
        LEGAREC
      </text>
    </svg>
  );
}
