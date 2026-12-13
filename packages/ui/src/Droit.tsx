import { Icone } from './Icone';
import type { IconName } from './icons';
import css from './Droit.module.css';
import tones from './tones.module.css';
import type { LayoutProps, Tone } from './types';

/** `limited`: on a part only, which the words say (« Ses dossiers », « Lecture »…). */
export type DroitAccess = 'yes' | 'limited' | 'delegated' | 'no';
export interface DroitProps extends LayoutProps {
  access: DroitAccess;
  /** Always written: the icon only repeats the words, so the right reads without colour and without the icon. */
  label: string;
  /** A precision under the words: « technique », « jamais un Directeur »… */
  detail?: string;
}

/** Each kind of right has its own shape and tone (Paramètres › Rôles et permissions, 13/12/2026). */
export const DROIT_LOOK: Record<DroitAccess, { icon: IconName; tone: Tone }> = {
  yes: { icon: 'check', tone: 'success' },
  limited: { icon: 'filter', tone: 'marine' },
  delegated: { icon: 'key', tone: 'or' },
  no: { icon: 'minus', tone: 'neutral' },
};

/** A right in a matrix of permissions: a small mark, then its words, then its precision. */
export function Droit({ access, label, detail, layout }: DroitProps) {
  const look = DROIT_LOOK[access];
  return (
    <span className={`${tones.tone} ${css.root}`} data-tone={look.tone} data-access={access} style={layout}>
      <span aria-hidden className={css.mark}>
        <Icone icon={look.icon} size={12} stroke={2.5} />
      </span>
      <span className={css.text}>
        <span className={css.label}>{label}</span>
        {/* A space for whoever reads the text whole (screen readers, copy): the precision goes under the words. */}
        {detail && (
          <>
            {' '}
            <span className={css.detail}>{detail}</span>
          </>
        )}
      </span>
    </span>
  );
}
