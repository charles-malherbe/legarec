import type { ReactNode } from 'react';
import { Badge } from './Badge';
import { Bouton } from './Bouton';
import css from './Carte.module.css';
import type { IconName } from './icons';
import { TexteIdentifiants } from './Identifiant';
import type { LayoutProps, Tone } from './types';

export interface CarteProps extends LayoutProps {
  title?: string;
  description?: string;
  badge?: string;
  badgeTone?: Tone;
  actionLabel?: string;
  actionIcon?: IconName;
  actionHref?: string;
  /** `link`: a short link on the line of the title, as « Voir le créancier → » in the mockup. */
  actionVariant?: 'secondary' | 'link';
  /** The action leads to a part not finished yet: « Bientôt », as `soon` of `Bouton`. */
  actionSoon?: boolean | string;
  onAction?: () => void;
  padding?: 'none' | 'sm' | 'md';
  tone?: 'default' | 'subtle' | 'highlight' | 'danger';
  footer?: ReactNode;
  children?: ReactNode;
}

export function Carte({
  title,
  description,
  badge,
  badgeTone = 'neutral',
  actionLabel,
  actionIcon,
  actionHref,
  actionVariant = 'secondary',
  actionSoon,
  onAction,
  padding = 'md',
  tone = 'default',
  footer,
  children,
  layout,
}: CarteProps) {
  return (
    <section className={css.root} data-tone={tone} style={layout}>
      {title && (
        <div className={css.head} data-open={children ? true : undefined} data-action={actionLabel ? actionVariant : undefined}>
          <div className={css.text}>
            <div className={css.heading}>
              <h2 className={css.title}>{title}</h2>
              {badge && <Badge label={badge} tone={badgeTone} />}
            </div>
            {description && (
              <p className={css.description}>
                <TexteIdentifiants text={description} />
              </p>
            )}
          </div>
          {actionLabel && (
            <Bouton label={actionLabel} variant={actionVariant} size="sm" icon={actionIcon} href={actionHref} onPress={onAction} soon={actionSoon} />
          )}
        </div>
      )}
      <div className={css.body} data-padding={padding}>
        {children}
      </div>
      {footer && <div className={css.foot}>{footer}</div>}
    </section>
  );
}
