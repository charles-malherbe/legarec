import { LOW_VISION_PRESET, presetChanges, STANDARD_DISPLAY, TEXT_SIZES, type DisplaySettings, type ThemeChoice } from '@legarec/contracts';
import { useId } from 'react';
import type { Affichage } from './affichage';
import { Case } from './Case';
import { Interrupteur } from './Interrupteur';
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
 * The settings of the panel « Affichage » (docs/propositions/malvoyants.md, 3.1): « Mode malvoyant » first, which
 * applies its preset in one click, then each setting, then « Réinitialiser ». Shared by « Aa » on the three portals and
 * the sign-in pages, and by Mon compte › Préférences.
 */
export function ReglagesAffichage({ value, onChange, layout = 'panel' }: ReglagesAffichageProps) {
  const { display, theme } = value;
  const set = (next: Partial<DisplaySettings>) => onChange({ theme, display: { ...display, ...next } });
  const changes = presetChanges(display);
  return (
    <div className={css.root} data-layout={layout}>
      <div className={css.preset}>
        <Interrupteur
          checked={display.lowVision}
          label="Mode malvoyant"
          labelPosition="end"
          onToggle={(on) => onChange({ theme, display: on ? LOW_VISION_PRESET : STANDARD_DISPLAY })}
        />
        <span className={css.hint} aria-live="polite">
          {display.lowVision
            ? changes > 0
              ? `Mode malvoyant · ${changes} réglage${changes > 1 ? 's' : ''} modifié${changes > 1 ? 's' : ''}`
              : 'Texte à 150 %, contraste renforcé, espacement aéré, repères et messages persistants.'
            : 'Applique en un clic un affichage complet, à ajuster ensuite.'}
        </span>
      </div>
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
      <Choix label="Thème" value={theme} options={THEMES} onChange={(next) => onChange({ theme: next, display })} />
      <button
        type="button"
        className={css.reset}
        disabled={isStandard(display)}
        onClick={(event) => {
          // Disabled once done: the focus goes back to « Mode malvoyant » rather than out of the settings.
          event.currentTarget.closest(`.${css.root}`)?.querySelector<HTMLElement>('[role="switch"]')?.focus();
          onChange({ theme, display: STANDARD_DISPLAY });
        }}
      >
        Réinitialiser
      </button>
    </div>
  );
}

function Choix<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  const name = useId();
  return (
    <fieldset className={css.group}>
      <legend>{label}</legend>
      <div className={css.options}>
        {options.map(([id, text]) => (
          <label key={id} className={css.option} data-checked={id === value || undefined}>
            <input type="radio" name={name} value={id} checked={id === value} onChange={() => onChange(id)} />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
