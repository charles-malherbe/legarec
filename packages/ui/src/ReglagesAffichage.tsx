import { STANDARD_DISPLAY, TEXT_SIZES, type DisplaySettings, type ThemeChoice } from '@legarec/contracts';
import type { Affichage } from './affichage';
import { Button } from './shadcn/button';
import { Case } from './Case';
import { BoutonRadio, GroupeRadio } from './BoutonRadio';
import { Depliant } from './Depliant';
import css from './ReglagesAffichage.module.css';

export interface ReglagesAffichageProps {
  value: Affichage;
  /** Each choice applies at once (« Aperçu immédiat »). */
  onChange: (next: Affichage) => void;
  /** `panel`: the panel of « Aa », narrower; `page`: Mon compte › Préférences. */
  layout?: 'panel' | 'page';
}

const THEMES: [ThemeChoice, string][] = [
  ['light', 'Clair'],
  ['dark', 'Sombre'],
  ['system', 'Système'],
];
const CONTRASTS: [DisplaySettings['contrast'], string][] = [
  ['standard', 'Standard'],
  ['enhanced', 'Renforcé'],
  ['high', 'Élevé'],
];
const SPACINGS: [DisplaySettings['spacing'], string][] = [
  ['standard', 'Standard'],
  ['airy', 'Aéré'],
];
const FONTS: [DisplaySettings['font'], string][] = [
  ['roboto', 'Standard'],
  ['legible', 'Très lisible'],
];
const MESSAGES: [DisplaySettings['messages'], string][] = [
  ['normal', 'Normaux'],
  ['persistent', 'Persistants'],
];
const MOTIONS: [DisplaySettings['motion'], string][] = [
  ['device', 'Selon l’appareil'],
  ['reduced', 'Réduites'],
];
const KEYS = Object.keys(STANDARD_DISPLAY) as (keyof DisplaySettings)[];
const isStandard = (display: DisplaySettings) => KEYS.every((key) => display[key] === STANDARD_DISPLAY[key]);

/**
 * The display settings (docs/propositions/malvoyants.md, 3.1), in Mon compte › Préférences. Simplified on 13/12/2026:
 * « Thème » stays in sight; each setting goes under « Réglages détaillés », opened by itself when the display differs from the
 * standard one. No « Mode malvoyant » since 27/12/2026 (request of the user).
 */
export function ReglagesAffichage({ value, onChange, layout = 'panel' }: ReglagesAffichageProps) {
  const { display, theme } = value;
  const set = (next: Partial<DisplaySettings>) => onChange({ theme, display: { ...display, ...next } });
  // Opened by itself for a display of one's own.
  const custom = !isStandard(display);
  return (
    <div className={css.root} data-layout={layout}>
      <Choix size="md" label="Thème" value={theme} options={THEMES} onChange={(next) => onChange({ theme: next, display })} />
      <Depliant
        className={css.details}
        defaultOpen={custom}
        title="Réglages détaillés"
        hint="Taille du texte, contraste, espacement, police, repères, messages, animations"
      >
        <div className={css.detailed}>
          <Choix
            label="Taille du texte"
            value={String(display.textSize)}
            options={TEXT_SIZES.map((size) => [String(size), `${size} %`])}
            onChange={(size) => set({ textSize: Number(size) as DisplaySettings['textSize'] })}
          />
          <Choix label="Contraste" value={display.contrast} options={CONTRASTS} onChange={(contrast) => set({ contrast })} />
          <Choix label="Espacement" value={display.spacing} options={SPACINGS} onChange={(spacing) => set({ spacing })} />
          <Choix label="Police" value={display.font} options={FONTS} onChange={(font) => set({ font })} />
          <fieldset className={css.group}>
            <legend>Repères</legend>
            <Case label="Liens soulignés" checked={display.underlineLinks} onToggle={(underlineLinks) => set({ underlineLinks })} />
            <Case label="Focus renforcé" checked={display.strongFocus} onToggle={(strongFocus) => set({ strongFocus })} />
            <Case label="Icônes avec libellé" checked={display.iconLabels} onToggle={(iconLabels) => set({ iconLabels })} />
          </fieldset>
          <Choix label="Messages" value={display.messages} options={MESSAGES} onChange={(messages) => set({ messages })} />
          <Choix label="Animations" value={display.motion} options={MOTIONS} onChange={(motion) => set({ motion })} />
        </div>
      </Depliant>
      <Button
        variant="bare"

        className={css.reset}
        disabled={isStandard(display)}
        onClick={(event) => {
          // Disabled once done: the focus goes back to the theme, rather than out of the settings.
          const root = event.currentTarget.closest(`.${css.root}`);
          root?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
          onChange({ theme, display: STANDARD_DISPLAY });
        }}
      >
        Réinitialiser
      </Button>
    </div>
  );
}

function Choix<T extends string>({
  label,
  value,
  options,
  onChange,
  size,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
  size?: 'md';
}) {
  return (
    <fieldset role="presentation" className={css.group} data-size={size}>
      <legend>{label}</legend>
      <GroupeRadio label={label} value={value} onChange={onChange} className={css.options}>
        {options.map(([id, text]) => (
          <label key={id} className={css.option} data-checked={id === value || undefined}>
            <BoutonRadio value={id} />
            {text}
          </label>
        ))}
      </GroupeRadio>
    </fieldset>
  );
}
