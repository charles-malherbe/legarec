import type { ReactNode } from 'react';
import { Badge } from './Badge';
import { Bouton } from './Bouton';
import css from './Carte.module.css';
import type { IconName } from './icons';
import { TexteIdentifiants } from './Identifiant';
import { Information } from './Information';
import type { LayoutProps, Tone } from './types';

export interface CarteProps extends LayoutProps {
  title?: string;
  description?: string;
  /** How it works, for who needs it: behind an « i » beside the title. */
  info?: ReactNode;
  badge?: string;
  badgeTone?: Tone;
  actionLabel?: string;
  actionIcon?: IconName;
  actionHref?: string;
  /** `link`: a short link on the line of the title, as « Voir le créancier → » in the mockup. */
  actionVariant?: 'secondary' | 'link';
  /** The action leads to a part not finished yet: « Bientôt », as `soon` of `Bouton`. */
  actionSoon?: boolean | string;
  /** The action is under way (« Actualiser » reading again): its spinner, as `loading` of `Bouton`. */
  actionLoading?: boolean;
  onAction?: () => void;
  padding?: 'none' | 'sm' | 'md';
  tone?: 'default' | 'subtle' | 'highlight' | 'danger';
  footer?: ReactNode;
  /** As tall as the tallest card of its row (`layout.even`), its footer at the bottom. */
  fill?: boolean;
  children?: ReactNode;
}

export function Carte({
  title,
  description,
  info,
  badge,
  badgeTone = 'neutral',
  actionLabel,
  actionIcon,
  actionHref,
  actionVariant = 'secondary',
  actionSoon,
  actionLoading,
  onAction,
  padding = 'md',
  tone = 'default',
  footer,
  fill,
  children,
  layout,
}: CarteProps) {
  return (
    <section className={css.root} data-tone={tone} data-fill={fill || undefined} style={layout}>
      {title && (
        <div className={css.head} data-open={children ? true : undefined} data-action={actionLabel ? actionVariant : undefined}>
          <div className={css.text}>
            <div className={css.heading}>
              {/* The « i » stays beside its title, however many lines it takes. */}
              <span className={css.named}>
                <h2 className={css.title}>
                  <TexteIdentifiants text={title} />
                </h2>
                {info && <Information title={title}>{info}</Information>}
              </span>
              {badge && <Badge label={badge} tone={badgeTone} />}
            </div>
            {description && (
              <p className={css.description}>
                <TexteIdentifiants text={description} />
              </p>
            )}
          </div>
          {actionLabel && (
            <Bouton
              label={actionLabel}
              variant={actionVariant}
              size="sm"
              icon={actionIcon}
              href={actionHref}
              onPress={onAction}
              soon={actionSoon}
              loading={actionLoading}
            />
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
