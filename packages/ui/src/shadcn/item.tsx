import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/*
 * shadcn/ui « Item » (new-york, 26/12/2026): a line of a list with its icon, its title, its text and its actions. Ours: a
 * real `ul` and `li`; the gutters, the alternated rows and the tones are those of ListeElements.module.css.
 */
export function ItemGroup({ className, ...props }: ComponentProps<'ul'>) {
  return <ul data-slot="item-group" className={cn('flex flex-col', className)} {...props} />;
}
export function Item({ className, ...props }: ComponentProps<'li'>) {
  return <li data-slot="item" className={cn('flex flex-wrap items-center', className)} {...props} />;
}
type Part = ComponentProps<'span'> & { asChild?: boolean };
const partOf = (slot: string, classes: string) =>
  function ItemPart({ className, asChild = false, ...props }: Part) {
    const Comp = asChild ? Slot.Root : 'span';
    return <Comp data-slot={slot} className={cn(classes, className)} {...props} />;
  };
export const ItemMedia = partOf('item-media', 'flex shrink-0 items-center justify-center');
export const ItemContent = partOf('item-content', 'flex min-w-0 flex-1 flex-col');
export const ItemTitle = partOf('item-title', 'font-medium');
export const ItemDescription = partOf('item-description', 'text-muted-foreground');
export const ItemActions = partOf('item-actions', 'flex items-center');
