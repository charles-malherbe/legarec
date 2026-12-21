import { Separator as SeparatorPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/** shadcn/ui « Separator » on Radix (20/12/2026), drawn for the eye only. */
export function Separator({ className, ...props }: ComponentProps<typeof SeparatorPrimitive.Root>) {
  return <SeparatorPrimitive.Root data-slot="separator" decorative className={cn('h-px w-full shrink-0 bg-border', className)} {...props} />;
}
