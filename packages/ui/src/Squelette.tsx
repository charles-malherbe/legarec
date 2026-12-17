import { Skeleton } from '@mantine/core';
import css from './Squelette.module.css';

export interface SqueletteProps {
  width?: number | string;
  height?: number | string;
  /** A disc, as the avatar of a line. */
  circle?: boolean;
  className?: string;
}

/**
 * What is being read (17/12/2026): the `Skeleton` of Mantine in the colours of Legarec, hidden from screen readers (the
 * list says « Chargement en cours… » once).
 */
export function Squelette({ width, height, circle, className }: SqueletteProps) {
  return <Skeleton aria-hidden width={width} height={height} circle={circle} className={className} classNames={{ root: css.root }} />;
}
