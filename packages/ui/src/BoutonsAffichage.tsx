import { nativeHost } from '@legarec/platform';
import type { Affichage } from './affichage';
import { Button } from './shadcn/button';
import { BoutonMalvoyant } from './BoutonMalvoyant';
import { Icone } from './Icone';
import css from './PageConnexion.module.css';

export interface BoutonsAffichageProps {
  value: Affichage;
  onChange: (next: Affichage) => void;
}

/**
 * « Mode malvoyant » and moon (dark mode) buttons of the public screens; no « Aa » since 13/12/2026 (the settings stay in Mon compte › Préférences).
 * None in the desktop application (25/12/2026, request of the user): the theme is chosen once signed in.
 */
export function BoutonsAffichage({ value, onChange }: BoutonsAffichageProps) {
  if (nativeHost()) return null;
  // « Système » follows the device: the moon says what is shown.
  const dark = value.theme === 'dark' || (value.theme === 'system' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  return (
    <span role="group" aria-label="Affichage" className={css.display}>
      <BoutonMalvoyant value={value} onChange={onChange} />
      <Button
        variant="bare"

        aria-pressed={dark}
        title="Mode sombre"
        aria-label="Mode sombre"
        onClick={() => onChange({ ...value, theme: dark ? 'light' : 'dark' })}
      >
        <Icone icon="moon" size={16} stroke={1.7} />
        <span data-icon-label>Mode sombre</span>
      </Button>
    </span>
  );
}
