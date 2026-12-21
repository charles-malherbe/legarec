import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** The classes of a shadcn component, the later ones winning over the earlier (19/12/2026). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
