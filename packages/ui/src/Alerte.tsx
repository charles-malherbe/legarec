import { useId, useState, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import { Button } from './shadcn/button';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import type { IconName } from './icons';
import { Alert, AlertDescription, AlertTitle } from './shadcn/alert';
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

/**
 * An alert (17/12/2026; drawn as shadcn/ui's Alert since 19/12/2026, the markup of Mantine's kept) in the colours of
 * Legarec, closed when it may be. Named by its title, described by its text.
 */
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
  const titleId = useId();
  const messageId = useId();
  // Hidden until it says something else: a new message is shown again.
  const [hidden, setHidden] = useState<string | null>(null);
  const closable = onDismiss !== undefined || (dismissible ?? (!actionLabel && (tone === 'info' || tone === 'success' || tone === 'neutral')));
  if (hidden === said && !onDismiss) return null;
  const message =
    text || children || actionLabel ? (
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
    ) : null;
  return (
    <Alert
      role={tone === 'danger' ? 'alert' : 'status'}
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={message ? messageId : undefined}
      className={`${tones.tone} ${css.root}`}
      data-tone={tone}
      data-compact={compact || undefined}
      data-closable={closable || undefined}
      style={layout}
    >
      <div className={css.wrapper}>
        <div className={css.icon}>
          <Icone icon={icon ?? ICON[tone]} size={18} />
        </div>
        <div className={css.body}>
          {title && (
            <AlertTitle className={css.title} id={titleId}>
              <TexteIdentifiants text={title} />
            </AlertTitle>
          )}
          {(message || closable) && (
            <AlertDescription className={css.message} id={messageId}>
              {message}
              {/* Our own button, so that its cross is the icon of the catalogue (Tabler only, 18/12/2026). */}
              {closable && (
                <Button
                  variant="bare"

                  className={css.close}
                  aria-label={onDismiss ? 'Fermer' : 'Masquer le message'}
                  onClick={onDismiss ?? (() => setHidden(said))}
                >
                  <Icone icon="x" size={16} />
                </Button>
              )}
            </AlertDescription>
          )}
        </div>
      </div>
    </Alert>
  );
}
