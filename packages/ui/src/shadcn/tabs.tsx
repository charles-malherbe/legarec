import { Tabs as TabsPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/* shadcn/ui « Tabs » on Radix (new-york, 26/12/2026): arrows, Home and End are Radix's. The looks are in Onglets.module.css. */
export function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn(className)} {...props} />;
}
export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List data-slot="tabs-list" className={cn('flex rounded-md bg-accent', className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'inline-flex cursor-pointer touch-manipulation items-center gap-1.5 bg-transparent font-medium whitespace-nowrap transition-colors [-webkit-tap-highlight-color:transparent]',
        className,
      )}
      {...props}
    />
  );
}
