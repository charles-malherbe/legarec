import type { CSSProperties } from 'react';
import { ICONS, isIconName, type IconName } from './icons';

export interface IconeProps {
  icon: IconName;
  size?: number;
  stroke?: number;
  color?: string;
  /** Says what the icon means, when nothing else does: the icon becomes an image (`role="img"`). Without it, it is hidden. */
  label?: string;
  layout?: CSSProperties;
}

// The stroke follows the size, so that a small icon stays legible and a large one does not look heavy.
export const strokeFor = (size: number) => (size <= 14 ? 2.25 : size >= 20 ? 1.75 : 2);

/**
 * An icon of the catalogue (Tabler only, 18/12/2026). Either decorative, hidden from assistive technologies
 * (`aria-hidden="true"`), or meaningful with its `label` (`role="img"` and `aria-label`). A name missing from the
 * catalogue is refused.
 */
export function Icone({ icon, size = 18, stroke = strokeFor(size), color = 'currentColor', label, layout }: IconeProps) {
  if (!isIconName(icon)) {
    // Refused in development and in the tests; in production, a name sent by the API is never worth a broken page.
    if (import.meta.env.DEV) throw new Error(`Icône inconnue du catalogue : « ${String(icon)} ».`);
    console.error('Unknown icon', icon);
    return null;
  }
  const Drawn = ICONS[icon];
  const named = !!label?.trim();
  return (
    <Drawn
      size={size}
      stroke={stroke}
      color={color}
      focusable="false"
      data-icone={icon}
      {...(named ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' })}
      style={{ flexShrink: 0, ...layout }}
    />
  );
}
