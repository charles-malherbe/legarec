import { Switch } from '@mantine/core';
import { Icone } from './Icone';
import css from './Interrupteur.module.css';
import type { LayoutProps } from './types';

export interface InterrupteurProps extends LayoutProps {
  checked: boolean;
  label: string;
  labelPosition?: 'none' | 'start' | 'end';
  disabled?: boolean;
  locked?: boolean;
  size?: 'sm' | 'md';
  onToggle?: (next: boolean) => void;
}
/** The measures of Legarec, given to the `Switch` of Mantine as its own variables. */
const SIZES = {
  md: { '--switch-width': '44px', '--switch-height': 'var(--control-xs)', '--switch-thumb-size': '22px' },
  sm: { '--switch-width': '36px', '--switch-height': '22px', '--switch-thumb-size': '16px' },
} as const;

/**
 * A switch (17/12/2026: the `Switch` of Mantine, « Préférer les switch Mantine »), in the colours of Legarec. Locked, it
 * shows a padlock and does not move: a legal or security obligation, or a choice of the firm.
 */
export function Interrupteur({ checked, label, labelPosition = 'none', disabled, locked, size = 'md', onToggle, layout }: InterrupteurProps) {
  return (
    <Switch
      checked={checked}
      onChange={(event) => {
        if (!locked) onToggle?.(event.currentTarget.checked);
      }}
      aria-label={label}
      aria-disabled={locked || undefined}
      disabled={disabled}
      title={locked ? (checked ? 'Toujours actif : obligation légale ou de sécurité' : 'Désactivé par décision du cabinet') : undefined}
      label={labelPosition === 'none' ? undefined : label}
      labelPosition={labelPosition === 'start' ? 'left' : 'right'}
      thumbIcon={locked ? <Icone icon="lock" size={12} /> : undefined}
      withThumbIndicator={false}
      vars={() => ({ root: { ...SIZES[size], '--switch-track-label-padding': '3px', '--switch-color': 'var(--marine)' } })}
      classNames={{ root: css.root, input: css.input, body: css.body, track: css.track, thumb: css.thumb, label: css.label, labelWrapper: css.labelWrapper }}
      // On the root, not on the input Mantine gives the other props to: the track is dimmed from there.
      wrapperProps={{ 'data-locked': locked || undefined }}
      style={layout}
    />
  );
}
