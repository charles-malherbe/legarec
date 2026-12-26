import type { ComponentProps } from 'react';
import { cn } from '../cn';
import { Button } from './button';

/* shadcn/ui « Pagination » (new-york, 26/12/2026). Ours: buttons, not links, since the page is a state of the list. */
export function Pagination({ className, ...props }: ComponentProps<'nav'>) {
  return <nav data-slot="pagination" className={cn('flex w-full', className)} {...props} />;
}
export function PaginationContent({ className, ...props }: ComponentProps<'ul'>) {
  return <ul data-slot="pagination-content" className={cn('m-0 flex list-none flex-row items-center gap-1 p-0', className)} {...props} />;
}
export function PaginationItem({ className, ...props }: ComponentProps<'li'>) {
  return <li data-slot="pagination-item" className={cn('flex items-center gap-1', className)} {...props} />;
}
export function PaginationLink({ isActive, ...props }: ComponentProps<typeof Button> & { isActive?: boolean }) {
  return <Button data-slot="pagination-link" aria-current={isActive ? 'page' : undefined} variant={isActive ? 'default' : 'outline'} size="sm" {...props} />;
}
export function PaginationEllipsis({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span aria-hidden data-slot="pagination-ellipsis" className={cn('flex items-center justify-center', className)} {...props}>
      …
    </span>
  );
}
