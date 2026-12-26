import { Popover } from 'radix-ui';
import type { ReactNode } from 'react';
import { TexteIdentifiants } from './Identifiant';
import css from './Bulle.module.css';
import { Icone } from './Icone';

export interface BulleProps {
  /** What the button says, in the cell or the line. */
  label: string;
  /** The name of the button for a screen reader, when the label alone is not enough. */
  ariaLabel?: string;
  /** The title at the top of the bubble, and its name. */
  title: string;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Details read in place, without leaving a list (20/12/2026): the popover of shadcn/ui, built on Radix, opened by a link-like
 * button with its chevron. Escape or a click outside closes it, and the focus goes back to the button.
 */
export function Bulle({ label, ariaLabel, title, children, onOpenChange }: BulleProps) {
  return (
    <Popover.Root onOpenChange={onOpenChange}>
      <Popover.Trigger className={css.trigger} aria-label={ariaLabel}>
        {label}
        <Icone icon="chevron-down" size={14} />
      </Popover.Trigger>
      <Contenu title={title}>{children}</Contenu>
    </Popover.Root>
  );
}

/** What only some need to read, behind an « i » beside a title (26/12/2026): the same bubble, for paragraphs. */
export function BulleInfo({ title, children }: Pick<BulleProps, 'title' | 'children'>) {
  return (
    <Popover.Root>
      <Popover.Trigger className={css.info} aria-label={`Informations : ${title}`} title="Informations">
        <Icone icon="info" size={18} />
      </Popover.Trigger>
      <Contenu title={title}>
        <div className={css.text}>{children}</div>
      </Contenu>
    </Popover.Root>
  );
}

const Contenu = ({ title, children }: Pick<BulleProps, 'title' | 'children'>) => (
  <Popover.Portal>
    <Popover.Content className={css.content} align="start" sideOffset={6} collisionPadding={12} aria-label={title}>
      <strong className={css.title}>
        <TexteIdentifiants text={title} />
      </strong>
      {children}
    </Popover.Content>
  </Popover.Portal>
);
