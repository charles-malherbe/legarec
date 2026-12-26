import { Slider as SliderPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../cn';

/* shadcn/ui « Slider » on Radix (new-york, 26/12/2026). Ours: one thumb, which carries the name and the value said. */
export function Slider({ className, 'aria-label': label, 'aria-valuetext': text, ...props }: Omit<ComponentProps<typeof SliderPrimitive.Root>, 'children'>) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      className={cn(
        'relative flex h-6 w-full cursor-pointer touch-none items-center select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60',
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track data-slot="slider-track" className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-border-strong">
        <SliderPrimitive.Range data-slot="slider-range" className="absolute h-full bg-primary" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        data-slot="slider-thumb"
        aria-label={label}
        aria-valuetext={text}
        className="block size-4 shrink-0 rounded-full border-2 border-primary bg-card"
      />
    </SliderPrimitive.Root>
  );
}
