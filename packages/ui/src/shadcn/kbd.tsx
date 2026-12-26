import type { ComponentProps } from 'react';
import { cn } from '../cn';

/** shadcn/ui « Kbd » (new-york, 26/12/2026): the key of a shortcut. */
export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return <kbd data-slot="kbd" className={cn('pointer-events-none rounded-xs font-medium select-none', className)} {...props} />;
}
