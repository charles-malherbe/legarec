import { DropdownMenu as MenuPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';
import { Icone } from '../Icone';

/* shadcn/ui « Dropdown Menu » on Radix (new-york, 26/12/2026). Ours: never modal and not in a portal, so that it stays over the window it is opened from. */
export function DropdownMenu(props: ComponentProps<typeof MenuPrimitive.Root>) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" modal={false} {...props} />;
}
export function DropdownMenuTrigger(props: ComponentProps<typeof MenuPrimitive.Trigger>) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}
export function DropdownMenuContent({ className, sideOffset = 4, ...props }: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Content
      data-slot="dropdown-menu-content"
      sideOffset={sideOffset}
      collisionPadding={8}
      style={{ zIndex: 300 }}
      className={cn('rounded-md border bg-popover p-1 text-popover-foreground shadow-md', className)}
      {...props}
    />
  );
}
export function DropdownMenuItem({ className, ...props }: ComponentProps<typeof MenuPrimitive.Item>) {
  return <MenuPrimitive.Item data-slot="dropdown-menu-item" className={cn('flex cursor-pointer items-center gap-2 select-none', className)} {...props} />;
}
export function DropdownMenuRadioGroup(props: ComponentProps<typeof MenuPrimitive.RadioGroup>) {
  return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}
export function DropdownMenuRadioItem({ className, indicator, children, ...props }: ComponentProps<typeof MenuPrimitive.RadioItem> & { indicator?: string }) {
  return (
    <MenuPrimitive.RadioItem data-slot="dropdown-menu-radio-item" className={cn('flex cursor-pointer items-center gap-2 select-none', className)} {...props}>
      {children}
      <MenuPrimitive.ItemIndicator className={indicator}>
        <Icone icon="check" size={16} />
      </MenuPrimitive.ItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}
