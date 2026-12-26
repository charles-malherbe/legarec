import type { ComponentProps } from 'react';
import { cn } from '../cn';

const FIELD = 'w-full min-w-0 rounded-sm border border-input bg-card text-base text-foreground disabled:cursor-not-allowed';

/* shadcn/ui « Input », « Textarea » and « Native Select » (new-york, 26/12/2026). Ours: neither ring at the focus nor half-faded
   when disabled; the height and the states are in Champ.module.css, the opened list in Selection.module.css. */
/** `bare`: the frame and the colours are drawn around it (a search with its icon, the boxes of a code). */
export function Input({ className, bare, ...props }: ComponentProps<'input'> & { bare?: boolean }) {
  return <input data-slot="input" className={bare ? className : cn(FIELD, 'h-control-md px-3 leading-[inherit]', className)} {...props} />;
}
export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" className={cn(FIELD, 'px-3 py-2', className)} {...props} />;
}
export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return <select data-slot="native-select" className={cn(FIELD, 'h-control-md px-3 leading-[inherit]', className)} {...props} />;
}
