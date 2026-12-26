import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/* shadcn/ui « Switch » on Radix (new-york, 26/12/2026). Ours: its children go on the thumb, the padlock of a locked choice. */
export function Switch({ className, thumbClass, children, ...props }: ComponentProps<typeof SwitchPrimitive.Root> & { thumbClass?: string }) {
  return (
    <SwitchPrimitive.Root data-slot="switch" className={cn('peer inline-flex shrink-0 items-center rounded-full transition-colors', className)} {...props}>
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className={cn('rounded-full transition-transform', thumbClass)}>
        {children}
      </SwitchPrimitive.Thumb>
    </SwitchPrimitive.Root>
  );
}
