import { LOW_VISION_PRESET, LOW_VISION_THEME, STANDARD_DISPLAY } from '@legarec/contracts';
import type { Affichage } from './affichage';
import { Button } from './shadcn/button';
import { Icone } from './Icone';

export interface BoutonMalvoyantProps {
  value: Affichage;
  onChange: (next: Affichage) => void;
  /** Class given by the bar that holds it (Topbar, public screens). */
  className?: string;
  /**
   * Class of its name written beside the eye, where the bar has room (13/12/2026): the bar decides when it shows.
   * Without it, the name shows only with « Icônes avec libellé », as for every button with an icon alone.
   */
  textClassName?: string;
}

/**
 * « Mode malvoyant » in the bar itself (11/12/2026): one click applies the preset of the panel « Affichage » and its light
 * theme (13/12/2026), one more comes back to the standard display, the theme kept. The same switch as the first line of the panel, without opening it.
 */
/** The display after one click on « Mode malvoyant »: the preset and its light theme, or back to standard, the theme kept. */
export function toggledLowVision(value: Affichage): Affichage {
  return value.display.lowVision ? { theme: value.theme, display: STANDARD_DISPLAY } : { theme: LOW_VISION_THEME, display: LOW_VISION_PRESET };
}

export function BoutonMalvoyant({ value, onChange, className, textClassName }: BoutonMalvoyantProps) {
  const on = value.display.lowVision;
  return (
    <Button
      variant="bare"

      className={className}
      aria-pressed={on}
      aria-label="Mode malvoyant"
      title={on ? 'Mode malvoyant activé : un clic revient à l’affichage standard' : 'Mode malvoyant : thème clair, contraste renforcé, police très lisible'}
      data-lowvision={on || undefined}
      onClick={() => onChange(toggledLowVision(value))}
    >
      <Icone icon="eye" size={18} stroke={1.7} />
      {textClassName ? <span className={textClassName}>Mode malvoyant</span> : <span data-icon-label>Mode malvoyant</span>}
    </Button>
  );
}
