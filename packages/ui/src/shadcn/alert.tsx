import type { ComponentProps } from 'react';
import { cn } from '../cn';

/* shadcn/ui « Alert » (new-york, 26/12/2026). Ours: five tones (tones.module.css), and `status` unless it is an error. */
export function Alert({ className, role = 'alert', ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert" role={role} className={cn('relative rounded-lg border bg-card text-card-foreground', className)} {...props} />;
}
export function AlertTitle({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-title" className={cn('font-medium', className)} {...props} />;
}
export function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-description" className={cn(className)} {...props} />;
}
