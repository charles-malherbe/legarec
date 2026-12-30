import type { ChiffresClesProps } from '@legarec/ui';
import { createContext, use, useEffect, useRef } from 'react';

type Figures = Pick<ChiffresClesProps, 'label' | 'stats'>;

/** Where a section of the settings hands its figures: the head of the page, which shows them on « Statistiques ». */
export const SectionFigures = createContext<((figures: Figures | null) => void) | null>(null);

/**
 * The figures of a section, shown by the head of its page as on every other page (30/12/2026): the same button at the same
 * place, the same cards. Draws nothing itself.
 */
export function FiguresOfSection({ label, stats }: Figures) {
  const hand = use(SectionFigures);
  const latest = useRef(stats);
  useEffect(() => {
    latest.current = stats;
  });
  // Handed again only when a figure changes: what a press does is read when it is pressed.
  const written = JSON.stringify(stats);
  const presses = stats.map((stat) => !!stat.onPress).join();
  useEffect(() => {
    if (!hand) return undefined;
    hand({
      label,
      stats: latest.current.map((stat, index) => (stat.onPress ? { ...stat, onPress: () => latest.current[index]?.onPress?.() } : stat)),
    });
    return () => hand(null);
  }, [hand, label, written, presses]);
  return null;
}
