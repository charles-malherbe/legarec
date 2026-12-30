import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Badge } from './Badge';
import { Bouton } from './Bouton';
import css from './Carte.module.css';
import type { IconName } from './icons';
import { TexteIdentifiants } from './Identifiant';
import { Information } from './Information';
import { ligneCliquable } from './ligneCliquable';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './shadcn/card';
import type { LayoutProps, Tone } from './types';

export interface CarteProps extends LayoutProps {
  title?: string;
  description?: string;
  /** Before the title: the initials of who the card is about. */
  media?: ReactNode;
  /** The card is about something with its own page: its title leads there, and a click anywhere on it too. */
  href?: string;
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
  /** At the right end of the head: a state, a progress, a gauge. */
  tools?: ReactNode;
  /** A part of the page readers go to by its title. */
  region?: boolean;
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
  media,
  href,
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
  tools,
  region,
  padding = 'md',
  tone = 'default',
  footer,
  fill,
  children,
  layout,
}: CarteProps) {
  const id = useId();
  return (
    <Card asChild className={css.root} data-tone={tone} data-fill={fill || undefined} style={layout}>
      <section aria-labelledby={region && title ? id : undefined} {...(href ? ligneCliquable : undefined)}>
        {title && (
          <CardHeader className={css.head} data-open={children ? true : undefined} data-action={actionLabel ? actionVariant : undefined}>
            {media}
            <div className={css.text}>
              <div className={css.heading}>
                {/* The « i » stays beside its title, however many lines it takes. */}
                <span className={css.named}>
                  <CardTitle asChild className={css.title}>
                    <h2 id={region ? id : undefined}>
                      {href ? (
                        <Link to={href} data-opens>
                          <TexteIdentifiants text={title} />
                        </Link>
                      ) : (
                        <TexteIdentifiants text={title} />
                      )}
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
            {tools && <div className={css.tools}>{tools}</div>}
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
