import css from './Logo.module.css';
import { ARROWS, OUTLINE, SHIELD } from './marque/embleme';

export interface LogoProps {
  /** Height in pixels; the width follows the canvas of the media kit (about 3.15 times the height). */
  height?: number;
  /** Name read by screen readers; empty when the link or the heading that holds the logo already names the firm. */
  label?: string;
}

/**
 * The horizontal logo of the firm, set again on the portals (request of the user, 18/12/2026, which replaces the file of
 * 17/12/2026): the emblem of the media kit, then « LEGAREC » written in Poppins Bold, with the size, tracking and colour
 * of the kit; no rule and no slogan (requests of the user, 18/12/2026). Canvas and emblem are those of the colour logo of
 * the kit (2103 × 668); the name, 269.23 units high, starts where the kit's ink does (side bearing of Poppins taken off)
 * and its capitals are centred on the shield (97 to 571).
 * Colour on a light background, negative on navy (data-dark) or in dark mode.
 */
export function Logo({ height = 36, label = 'Legarec, cabinet de recouvrement' }: LogoProps) {
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <svg className={css.root} viewBox="0 0 2103 668" height={height} width={Math.round((height * 2103) / 668)} focusable="false" {...a11y}>
      <path className={css.outline} d={OUTLINE} transform="translate(-15 -15)" />
      <path className={css.shield} d={SHIELD} fillRule="evenodd" />
      <path className={css.arrows} d={ARROWS} fillRule="evenodd" />
      <text className={css.name} x="650" y="429">
        LEGAREC
      </text>
    </svg>
  );
}
