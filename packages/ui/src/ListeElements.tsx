import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from './cn';
import { Icone } from './Icone';
import type { IconName } from './icons';
import css from './ListeElements.module.css';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from './shadcn/item';
import type { Tone } from './types';

export interface ListeElementsProps {
  label?: string;
  /** Its own frame, for a list that lies on the page; without it, the list fills a `Carte padding="none"`. */
  framed?: boolean;
  /** Narrow lines, for a side card. */
  dense?: boolean;
  /** The page makes it scroll in its card: reached with the keyboard. */
  scrolls?: boolean;
  className?: string;
  children: ReactNode;
}
/** A list of things to read or to do: shadcn's « Item », one row in two on light grey (26/12/2026). */
export function ListeElements({ label, framed, dense, scrolls, className, children }: ListeElementsProps) {
  return (
    <ItemGroup
      aria-label={label}
      className={cn(css.list, className)}
      data-framed={framed || undefined}
      data-dense={dense || undefined}
      data-scrolls={scrolls || undefined}
      tabIndex={scrolls ? 0 : undefined}
    >
      {children}
    </ItemGroup>
  );
}

export interface ElementListeProps {
  /** The round mark of its kind: drawn for the eye only, the text says it too. */
  icon?: IconName;
  tone?: Tone;
  /** In place of the icon: a checkbox, an avatar, the initials. */
  media?: ReactNode;
  title: ReactNode;
  /** One line under the title for each of them. */
  description?: ReactNode | ReactNode[];
  actions?: ReactNode;
  /** The whole line leads there: no other control in it. */
  href?: string;
  unread?: boolean;
  done?: boolean;
  /** Under the line, on its whole width: a text, an answer. */
  children?: ReactNode;
}
export function ElementListe({ icon, tone = 'neutral', media, title, description, actions, href, unread, done, children }: ElementListeProps) {
  const lines = (Array.isArray(description) ? description : [description]).filter(Boolean) as ReactNode[];
  const content = (
    <>
      {(media ?? icon) && (
        <ItemMedia className={css.media} data-icon={media ? undefined : true} data-tone={tone} aria-hidden={media ? undefined : true}>
          {media ?? (icon && <Icone icon={icon} size={16} />)}
        </ItemMedia>
      )}
      <ItemContent className={css.content}>
        <ItemTitle className={css.title}>{title}</ItemTitle>
        {lines.map((line, index) => (
          <ItemDescription key={index} className={css.description}>
            {line}
          </ItemDescription>
        ))}
      </ItemContent>
      {actions && <ItemActions className={css.actions}>{actions}</ItemActions>}
      {children && <div className={css.more}>{children}</div>}
    </>
  );
  return (
    <Item className={css.item} data-unread={unread || undefined} data-done={done || undefined}>
      {href ? (
        <Link to={href} className={css.link}>
          {content}
        </Link>
      ) : (
        content
      )}
    </Item>
  );
}
