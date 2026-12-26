import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/*
 * shadcn/ui « Card » (new-york, 26/12/2026). Ours: `asChild`, so that a card stays a section and its title a heading; the
 * gutters are those of Carte.module.css.
 */
type Part = ComponentProps<'div'> & { asChild?: boolean };
const partOf = (slot: string, classes: string) =>
  function CardPart({ className, asChild = false, ...props }: Part) {
    const Comp = asChild ? Slot.Root : 'div';
    return <Comp data-slot={slot} className={cn(classes, className)} {...props} />;
  };

export const Card = partOf('card', 'rounded-lg border bg-card text-card-foreground shadow-sm');
export const CardHeader = partOf('card-header', 'flex items-start gap-2');
export const CardTitle = partOf('card-title', 'font-semibold');
export const CardDescription = partOf('card-description', 'text-muted-foreground');
export const CardContent = partOf('card-content', '');
export const CardFooter = partOf('card-footer', '');
