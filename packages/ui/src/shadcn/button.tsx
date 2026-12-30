import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/*
 * shadcn/ui « Button » (new-york, 26/12/2026). Ours: neither ring at the focus (decision of 14/12/2026; the frame comes back
 * with « Focus renforcé », tokens.css) nor shadow; it may shrink, and a greyed button still says why (its `title`).
 * The colours are the variables of tokens.css; the sizes of each variant are in Bouton.module.css.
 */
export const buttonVariants = cva(
  'inline-flex cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors [-webkit-tap-highlight-color:transparent] disabled:cursor-not-allowed [&_svg]:pointer-events-none',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground',
        destructive: 'bg-danger text-primary-foreground',
        outline: 'border bg-card text-foreground',
        secondary: 'bg-secondary text-secondary-foreground',
        ghost: 'bg-transparent text-text-2',
        // Nothing of the look: the screen draws it (a line of a list, a card, a pill).
        bare: '',
        link: 'bg-transparent text-marine-text underline-offset-4',
      },
      size: {
        default: 'h-control-md px-4',
        xs: 'h-control-xs px-2',
        sm: 'h-control-sm px-3',
        lg: 'h-control-lg px-6',
        icon: 'h-control-md min-w-control-md p-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = 'button',
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const classes = variant === 'bare' ? className : cn(buttonVariants({ variant, size }), className);
  // `asChild`: the look on the link given inside, which has no `type`.
  if (asChild) return <Slot.Root data-slot="button" className={classes} {...props} />;
  return <button type={type} data-slot="button" className={classes} {...props} />;
}
