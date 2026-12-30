import { Progress as ProgressPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/* shadcn/ui « Progress » on Radix (new-york, 26/12/2026). Ours: `tone` colours the bar (Progression.module.css). */
export function Progress({ className, barClass, tone, value, ...props }: ComponentProps<typeof ProgressPrimitive.Root> & { barClass?: string; tone?: string }) {
  return (
    <ProgressPrimitive.Root data-slot="progress" value={value} className={cn('overflow-hidden rounded-full bg-accent', className)} {...props}>
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        data-tone={tone}
        className={cn('h-full bg-primary', barClass)}
        style={{ width: `${value ?? 0}%` }}
      />
    </ProgressPrimitive.Root>
  );
}
