import { cn } from './cn';
import { Skeleton } from './shadcn/skeleton';
import css from './Squelette.module.css';

export interface SqueletteProps {
  width?: number | string;
  height?: number | string;
  /** A disc, as the avatar of a line. */
  circle?: boolean;
  className?: string;
}

const size = (value: number | string | undefined) => (typeof value === 'number' ? `${value}px` : value);

/**
 * What is being read (17/12/2026): the skeleton of shadcn/ui (19/12/2026) in the colours of Legarec, hidden from screen
 * readers (the list says « Chargement en cours… » once).
 */
export function Squelette({ width, height, circle, className }: SqueletteProps) {
  const side = size(height);
  return (
    <Skeleton
      aria-hidden
      className={cn(css.root, className)}
      data-circle={circle || undefined}
      style={{ width: circle ? side : (size(width) ?? '100%'), height: side }}
    />
  );
}
