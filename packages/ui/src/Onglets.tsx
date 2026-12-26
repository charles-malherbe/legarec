import { UnstyledButton } from './shadcn/unstyled-button';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import css from './Onglets.module.css';
import { NonLus } from './NonLus';
import type { LayoutProps } from './types';

export interface OngletItem {
  label: string;
  count?: string | number;
  /** What the count is, for a screen reader: « non lus ». */
  countLabel?: string;
  /** What is not read: a blue pill, whichever tab is open; nothing at 0. */
  unread?: number;
  selected: boolean;
  tip?: string;
  controls?: string;
  pick: () => void;
}
export interface OngletsProps extends LayoutProps {
  items: OngletItem[];
  variant?: 'segment' | 'underline';
  label?: string;
}

export function Onglets({ items, variant = 'segment', label = 'Filtrer', layout }: OngletsProps) {
  const strip = useRef<HTMLDivElement>(null);
  const opened = items.findIndex((item) => item.selected);
  // On a phone the tabs scroll sideways: the open one comes into view (23/12/2026). Only the strip moves, never the page.
  useEffect(() => {
    const box = strip.current;
    const tab = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (box && tab && box.scrollWidth > box.clientWidth) box.scrollLeft = tab.offsetLeft - (box.clientWidth - tab.offsetWidth) / 2;
  }, [opened, items.length]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = items.findIndex((item) => item.selected);
    const next = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const index = (next + items.length) % items.length;
    items[index]?.pick();
    event.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')[index]?.focus();
  };
  const none = !items.some((item) => item.selected);
  return (
    <div ref={strip} role="tablist" aria-label={label} className={css.root} data-variant={variant} style={layout} onKeyDown={onKeyDown} tabIndex={-1}>
      {items.map((item, index) => (
        <UnstyledButton
          key={item.label}
          role="tab"
          aria-selected={item.selected}
          aria-controls={item.controls}
          tabIndex={item.selected || (none && index === 0) ? 0 : -1}
          title={item.tip}
          className={css.tab}
          onClick={item.pick}
        >
          {item.label}
          {item.count !== undefined && item.count !== '' && (
            <span className={css.count}>
              {item.count}
              {item.countLabel && <span className={css.hidden}> {item.countLabel}</span>}
            </span>
          )}
          <NonLus count={item.unread} label={item.unread === 1 ? 'non lu' : 'non lus'} />
        </UnstyledButton>
      ))}
    </div>
  );
}
