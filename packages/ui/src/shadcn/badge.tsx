import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/*
 * shadcn/ui « Badge » (new-york, 26/12/2026). Ours: the tones are pastel (tones.module.css), and it may shrink and wrap on a
 * phone rather than leave the screen.
 */
const badgeVariants = cva('inline-flex items-center gap-1 rounded-full border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap', {
  variants: { variant: { secondary: 'bg-secondary text-secondary-foreground', outline: 'border-border text-foreground' } },
  defaultVariants: { variant: 'secondary' },
});

export function Badge({ className, variant, ...props }: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}
