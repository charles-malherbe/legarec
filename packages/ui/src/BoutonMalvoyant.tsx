import { LOW_VISION_PRESET, STANDARD_DISPLAY } from '@legarec/contracts';
import type { Affichage } from './affichage';
import { Icone } from './Icone';

export interface BoutonMalvoyantProps {
  value: Affichage;
  onChange: (next: Affichage) => void;
  /** Class given by the bar that holds it (Topbar, public screens). */
  className?: string;
}

/**
 * « Mode malvoyant » in the bar itself (11/12/2026): one click applies the preset of the panel « Affichage », one more
 * comes back to the standard display. The same switch as the first line of the panel, without opening it.
 */
export function BoutonMalvoyant({ value, onChange, className }: BoutonMalvoyantProps) {
  const on = value.display.lowVision;
  return (
    <button
      type="button"
      className={className}
      aria-pressed={on}
      aria-label="Mode malvoyant"
      title={on ? 'Mode malvoyant activé : cliquez pour revenir à l’affichage standard' : 'Mode malvoyant : texte à 150 %, contraste renforcé, espacement aéré'}
      data-lowvision={on || undefined}
      onClick={() => onChange({ theme: value.theme, display: on ? STANDARD_DISPLAY : LOW_VISION_PRESET })}
    >
      <Icone icon="eye" size={18} stroke={1.7} />
      <span data-icon-label>Mode malvoyant</span>
    </button>
  );
}
