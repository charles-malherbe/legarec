import type { Affichage } from './affichage';
import { BoutonMalvoyant } from './BoutonMalvoyant';
import { Icone } from './Icone';
import { PanneauAffichage } from './PanneauAffichage';
import css from './PageConnexion.module.css';

export interface BoutonsAffichageProps {
  value: Affichage;
  onChange: (next: Affichage) => void;
}

/** « Aa » (the panel « Affichage »), « Mode malvoyant » and moon (dark mode) buttons of the public screens. */
export function BoutonsAffichage({ value, onChange }: BoutonsAffichageProps) {
  // « Système » follows the device: the moon says what is shown.
  const dark = value.theme === 'dark' || (value.theme === 'system' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  return (
    <span role="group" aria-label="Affichage" className={css.display}>
      <PanneauAffichage value={value} onChange={onChange} />
      <BoutonMalvoyant value={value} onChange={onChange} />
      <button
        type="button"
        aria-pressed={dark}
        title="Mode sombre"
        aria-label="Mode sombre"
        onClick={() => onChange({ ...value, theme: dark ? 'light' : 'dark' })}
      >
        <Icone icon="moon" size={16} stroke={1.7} />
        <span data-icon-label>Mode sombre</span>
      </button>
    </span>
  );
}
