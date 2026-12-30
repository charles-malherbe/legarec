import { Icone } from './Icone';
import type { IconName } from './icons';
import { Badge as Base } from './shadcn/badge';
import tones from './tones.module.css';
import type { LayoutProps, Tone } from './types';
import css from './Badge.module.css';

export interface BadgeProps extends LayoutProps {
  label: string;
  tone?: Tone;
  variant?: 'soft' | 'outline';
  size?: 'sm' | 'md';
  dot?: boolean;
  icon?: IconName;
  title?: string;
}

export function Badge({ label, tone = 'neutral', variant = 'soft', size = 'sm', dot, icon, title, layout }: BadgeProps) {
  return (
    // The label in its own span, as Mantine's Badge drew it (19/12/2026): the CSS lays the dot, the icon and the text in it.
    <Base
      variant={variant === 'outline' ? 'outline' : 'secondary'}
      title={title}
      data-tone={tone}
      data-look={variant}
      data-size={size}
      className={`${tones.tone} ${css.root}`}
      style={layout}
    >
      <span>
        {dot && <span aria-hidden className={css.dot} />}
        {icon && <Icone icon={icon} size={size === 'md' ? 14 : 12} />}
        {label}
      </span>
    </Base>
  );
}
