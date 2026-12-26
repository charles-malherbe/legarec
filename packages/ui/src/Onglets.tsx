import { useEffect, useRef } from 'react';
import { Tabs, TabsList, TabsTrigger } from './shadcn/tabs';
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
  return (
    // The values are the labels: arrows, Home and End choose a tab as Radix does, and nothing is chosen when none is.
    <Tabs value={items[opened]?.label ?? ''} onValueChange={(name) => items.find((item) => item.label === name)?.pick()} asChild>
      <TabsList ref={strip} aria-label={label} className={css.root} data-variant={variant} style={layout}>
        {items.map((item) => (
          // Its panel is the page itself unless `controls` names it: Radix would name one that does not exist.
          <TabsTrigger key={item.label} value={item.label} aria-controls={item.controls} title={item.tip} className={css.tab}>
            {item.label}
            {item.count !== undefined && item.count !== '' && (
              <span className={css.count}>
                {item.count}
                {item.countLabel && <span className={css.hidden}> {item.countLabel}</span>}
              </span>
            )}
            <NonLus count={item.unread} label={item.unread === 1 ? 'non lu' : 'non lus'} />
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
