import { Indicator, Avatar as MantineAvatar } from '@mantine/core';
import tones from './tones.module.css';
import css from './Avatar.module.css';
import type { LayoutProps, Tone } from './types';

export interface AvatarProps extends LayoutProps {
  initials?: string;
  title: string;
  size?: 24 | 32 | 40 | 48;
  tone?: Tone;
  presence?: 'call' | 'dispo' | 'pause' | 'off';
}
const PRESENCE = { call: 'En appel', dispo: 'Disponible', pause: 'En pause', off: 'Hors ligne' } as const;
/** The colour of each presence on the dot. */
const DOT = { call: 'var(--danger)', dispo: 'var(--success)', pause: 'var(--warning)', off: 'var(--text-3)' } as const;

export function Avatar({ initials, title, size = 40, tone = 'marine', presence, layout }: AvatarProps) {
  const text = (
    initials ??
    title
      .split(' ')
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
  ).toUpperCase();
  return (
    <span className={`${tones.tone} ${css.root}`} data-tone={tone} data-size={size} title={title} style={layout}>
      {/* The presence on the Indicator of Mantine (17/12/2026), in the corner of the disc; said in its name. */}
      <Indicator
        inline
        disabled={!presence}
        position="bottom-end"
        size="var(--dot)"
        offset={4}
        withBorder
        color={presence ? DOT[presence] : undefined}
        classNames={{ indicator: css.presence }}
        data-presence={presence}
      >
        <MantineAvatar unstyled component="span" role="img" aria-label={presence ? `${title}, ${PRESENCE[presence]}` : title} className={css.disc}>
          {text}
        </MantineAvatar>
      </Indicator>
    </span>
  );
}
