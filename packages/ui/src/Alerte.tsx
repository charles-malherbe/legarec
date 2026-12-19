import { Alert } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import type { IconName } from './icons';
import css from './Alerte.module.css';
import tones from './tones.module.css';
import type { LayoutProps } from './types';

export interface AlerteProps extends LayoutProps {
  tone?: 'info' | 'success' | 'warning' | 'danger' | 'neutral';
  title?: string;
  text?: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
  /** Closed by the screen itself (« Fermer »): it decides whether the alert comes back. */
  onDismiss?: () => void;
  /**
   * « Masquer le message » (17/12/2026): the alert closes itself until its text changes. By default, an information or a
   * success without action may be closed; a warning, an error or an alert that asks for an action stays.
   */
  dismissible?: boolean;
  compact?: boolean;
  icon?: IconName;
  children?: ReactNode;
}
const ICON = { info: 'info', success: 'check-circle', warning: 'alert', danger: 'x-circle', neutral: 'info' } as const;

/** An alert of Mantine (`Alert`, 17/12/2026) in the colours of Legarec, closed when it may be. */
export function Alerte({
  tone = 'warning',
  title,
  text,
  actionLabel,
  actionHref,
  onAction,
  onDismiss,
  dismissible,
  compact,
  icon,
  children,
  layout,
}: AlerteProps) {
  const said = `${title ?? ''}\n${text ?? ''}`;
  // Hidden until it says something else: a new message is shown again.
  const [hidden, setHidden] = useState<string | null>(null);
  const closable = onDismiss !== undefined || (dismissible ?? (!actionLabel && (tone === 'info' || tone === 'success' || tone === 'neutral')));
  if (hidden === said && !onDismiss) return null;
  return (
    <Alert
      unstyled
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`${tones.tone} ${css.root}`}
      classNames={{ wrapper: css.wrapper, icon: css.icon, body: css.body, title: css.title, message: css.message, closeButton: css.close }}
      data-tone={tone}
      data-compact={compact || undefined}
      style={layout}
      icon={<Icone icon={icon ?? ICON[tone]} size={18} />}
      title={title ? <TexteIdentifiants text={title} /> : undefined}
      data-closable={closable || undefined}
    >
      {text || children || actionLabel ? (
        <>
          {text && (
            <span>
              <TexteIdentifiants text={text} />
            </span>
          )}
          {children}
          {actionLabel && (
            <span className={css.action}>
              <Bouton label={actionLabel} variant="secondary" size="sm" href={actionHref} onPress={onAction} />
            </span>
          )}
        </>
      ) : null}
      {/* Our own button, so that its cross is the icon of the catalogue (Tabler only, 18/12/2026), not Mantine's. */}
      {closable && (
        <button type="button" className={css.close} aria-label={onDismiss ? 'Fermer' : 'Masquer le message'} onClick={onDismiss ?? (() => setHidden(said))}>
          <Icone icon="x" size={16} />
        </button>
      )}
    </Alert>
  );
}
