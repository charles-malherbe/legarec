import type { ComponentProps } from 'react';
import { cn } from '../cn';

/** shadcn/ui « Skeleton » (19/12/2026). */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="skeleton" className={cn('animate-pulse rounded-md bg-accent', className)} {...props} />;
}
