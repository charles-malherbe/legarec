import type { ComponentProps } from 'react';
import { cn } from '../cn';

/**
 * A native button with nothing of the browser's look (border, background, padding, font): the reset Mantine's
 * UnstyledButton gave (19/12/2026). The look is the component's own, in its CSS module.
 */
export function UnstyledButton({ className, type = 'button', ...props }: ComponentProps<'button'>) {
  return (
    <button
      type={type}
      className={cn(
        'm-0 cursor-pointer appearance-none border-0 bg-transparent p-0 text-left text-inherit no-underline [font:inherit] touch-manipulation [-webkit-tap-highlight-color:transparent] disabled:cursor-not-allowed',
        className,
      )}
      {...props}
    />
  );
}
