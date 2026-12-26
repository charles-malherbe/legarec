import { Checkbox as CheckboxPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';
import { Icone } from '../Icone';

/** shadcn/ui « Checkbox » on Radix (new-york, 26/12/2026). Ours: the mark of the catalogue (Tabler), a line when some are ticked. */
export function Checkbox({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn('peer grid size-[18px] shrink-0 place-content-center rounded-xs border border-input bg-card p-0 text-white transition-colors', className)}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="grid place-content-center text-current">
        <Icone icon={props.checked === 'indeterminate' ? 'minus' : 'check'} size={14} stroke={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
