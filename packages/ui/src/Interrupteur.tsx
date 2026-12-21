import { Switch } from 'radix-ui';
import type { CSSProperties } from 'react';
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

/**
 * A switch (17/12/2026; the switch of Radix, as shadcn/ui draws it, since 19/12/2026), in the colours of Legarec. Locked,
 * it shows a padlock and does not move: a legal or security obligation, or a choice of the firm.
 */
export function Interrupteur({ checked, label, labelPosition = 'none', disabled, locked, size = 'md', onToggle, layout }: InterrupteurProps) {
  const text = labelPosition === 'none' ? null : <span className={css.label}>{label}</span>;
  return (
    <label className={css.root} data-size={size} data-locked={locked || undefined} style={layout as CSSProperties}>
      {labelPosition === 'start' && text}
      <Switch.Root
        className={css.track}
        checked={checked}
        onCheckedChange={(next) => {
          if (!locked) onToggle?.(next);
        }}
        aria-label={label}
        aria-disabled={locked || undefined}
        data-locked={locked || undefined}
        disabled={disabled}
        title={locked ? (checked ? 'Toujours actif : obligation légale ou de sécurité' : 'Désactivé par décision du cabinet') : undefined}
      >
        <Switch.Thumb className={css.thumb}>{locked && <Icone icon="lock" size={12} />}</Switch.Thumb>
      </Switch.Root>
      {labelPosition === 'end' && text}
    </label>
  );
}
