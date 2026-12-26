import type { ReactNode } from 'react';
import { Badge } from './Badge';
import { Bouton } from './Bouton';
import css from './Carte.module.css';
import type { IconName } from './icons';
import { TexteIdentifiants } from './Identifiant';
import { Information } from './Information';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './shadcn/card';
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
    <Card asChild className={css.root} data-tone={tone} data-fill={fill || undefined} style={layout}>
      <section>
        {title && (
          <CardHeader className={css.head} data-open={children ? true : undefined} data-action={actionLabel ? actionVariant : undefined}>
            <div className={css.text}>
              <div className={css.heading}>
                {/* The « i » stays beside its title, however many lines it takes. */}
                <span className={css.named}>
                  <CardTitle asChild className={css.title}>
                    <h2>
                      <TexteIdentifiants text={title} />
                    </h2>
                  </CardTitle>
                  {info && <Information title={title}>{info}</Information>}
                </span>
                {badge && <Badge label={badge} tone={badgeTone} />}
              </div>
              {description && (
                <CardDescription asChild className={css.description}>
                  <p>
                    <TexteIdentifiants text={description} />
                  </p>
                </CardDescription>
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
          </CardHeader>
        )}
        <CardContent className={css.body} data-padding={padding}>
          {children}
        </CardContent>
        {footer && <CardFooter className={css.foot}>{footer}</CardFooter>}
      </section>
    </Card>
  );
}
