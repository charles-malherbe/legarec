import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../cn';

/*
 * shadcn/ui « Table » (new-york, 26/12/2026). Ours: `container` reaches the box that scrolls (its name, its styles), the
 * line height is that of the page, a cell may wrap, since a list must hold on a phone, and `after` stands in the box, under the table.
 */
type TableProps = ComponentProps<'table'> & { container?: ComponentProps<'div'> & { [data: `data-${string}`]: unknown }; after?: ReactNode };
export function Table({ className, container, after, ...props }: TableProps) {
  return (
    <div {...container} data-slot="table-container" className={cn('relative w-full overflow-x-auto', container?.className)}>
      <table data-slot="table" className={cn('w-full caption-bottom text-sm leading-[inherit]', className)} {...props} />
      {after}
    </div>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return <thead data-slot="table-header" className={cn(className)} {...props} />;
}

export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody data-slot="table-body" className={cn(className)} {...props} />;
}

export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return <tr data-slot="table-row" className={cn('transition-colors hover:bg-muted data-[state=selected]:bg-accent', className)} {...props} />;
}

export function TableHead({ className, scope = 'col', ...props }: ComponentProps<'th'>) {
  return <th data-slot="table-head" scope={scope} className={cn('px-2 text-left align-middle font-medium text-foreground', className)} {...props} />;
}

export function TableCell({ className, ...props }: ComponentProps<'td'>) {
  return <td data-slot="table-cell" className={cn('p-2 align-middle', className)} {...props} />;
}

export function TableCaption({ className, ...props }: ComponentProps<'caption'>) {
  return <caption data-slot="table-caption" className={cn('text-muted-foreground', className)} {...props} />;
}
