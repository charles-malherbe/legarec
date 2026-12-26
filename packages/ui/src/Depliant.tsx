import { useState, type ReactNode } from 'react';
import css from './Depliant.module.css';
import { Icone } from './Icone';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './shadcn/collapsible';

export interface DepliantProps {
  /** What opens it: « Voir les données ». */
  title: ReactNode;
  /** A line under it, when the title does not say what it holds. */
  hint?: string;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}

/** Details folded under their title (26/12/2026, in place of the browser's own): one look everywhere, a chevron that turns. */
export function Depliant({ title, hint, defaultOpen = false, className, children }: DepliantProps) {
  const [open, setOpen] = useState(defaultOpen);
  // Opens by itself when it becomes worth reading (« Mode malvoyant » just chosen); never folds what is being read.
  const [asked, setAsked] = useState(defaultOpen);
  if (asked !== defaultOpen) {
    setAsked(defaultOpen);
    if (defaultOpen) setOpen(true);
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={className}>
      <CollapsibleTrigger className={css.trigger}>
        <Icone icon="chevron-right" size={16} />
        <span>
          {title}
          {hint && <span className={css.hint}>{hint}</span>}
        </span>
      </CollapsibleTrigger>
      {/* Kept while folded, as the browser's own did: what was typed or loaded in it is still there. */}
      <CollapsibleContent forceMount hidden={!open} className={css.content}>
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
