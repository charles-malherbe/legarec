import { Avatar as AvatarPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/* shadcn/ui « Avatar » on Radix (new-york, 26/12/2026). Ours: initials only, no photo, and a dot for the presence. */
export function Avatar({ className, ...props }: ComponentProps<typeof AvatarPrimitive.Root>) {
  return <AvatarPrimitive.Root data-slot="avatar" className={cn('relative inline-flex shrink-0 rounded-full', className)} {...props} />;
}
export function AvatarFallback({ className, ...props }: ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn('inline-flex items-center justify-center rounded-full bg-muted', className)}
      {...props}
    />
  );
}
export function AvatarBadge({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="avatar-badge" className={cn('absolute rounded-full', className)} {...props} />;
}
