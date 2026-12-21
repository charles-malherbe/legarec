import { useCallback, useId, useState, type KeyboardEvent, type MouseEvent } from 'react';

/**
 * A list of options under a field (19/12/2026, in place of Mantine's Combobox): the arrows move the option chosen, Entrée
 * takes it, Échap closes; the field says which option is chosen (`aria-activedescendant`) and the focus never leaves it.
 * Shared by the proposals of `Champ` and by `ChampChoix`.
 */
export function useListe({ count, onPick, current = -1 }: { count: number; onPick: (index: number) => void; current?: number }) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  // The option the arrows are on; -1: none.
  const [active, setActive] = useState(-1);
  const shown = active < count ? active : -1;
  const optionId = useCallback((index: number) => `${listId}-${index}`, [listId]);
  const close = useCallback(() => {
    setOpen(false);
    setActive(-1);
  }, []);
  const move = (by: 1 | -1) => {
    if (count === 0) return;
    if (!open) {
      // Opened from the keyboard: on the option chosen, if it is in the list.
      setOpen(true);
      setActive(current >= 0 && current < count ? current : -1);
      return;
    }
    setActive((index) => (index < 0 || index >= count ? (by === 1 ? 0 : count - 1) : (index + by + count) % count));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter' && open && shown >= 0) {
      event.preventDefault();
      onPick(shown);
    } else if (event.key === 'Escape' && open) {
      close();
    }
  };
  return {
    open,
    /** Opens the list (focus, click, typing). */
    show: useCallback(() => setOpen(true), []),
    close,
    active: shown,
    /** Puts the arrows on an option: the first one that matches what is typed. */
    choose: setActive,
    listId,
    optionId,
    /** For the field: what it controls, and which option is chosen. */
    fieldProps: (role?: 'combobox') => ({
      ...(role ? { role } : {}),
      'aria-haspopup': 'listbox' as const,
      'aria-expanded': role ? open && count > 0 : undefined,
      'aria-controls': open ? listId : undefined,
      'aria-activedescendant': open && shown >= 0 ? optionId(shown) : undefined,
      'data-expanded': open || undefined,
      onKeyDown,
    }),
    /** For each option: chosen by a click, without the field losing its focus. */
    optionProps: (index: number) => ({
      id: optionId(index),
      role: 'option' as const,
      'data-combobox-selected': shown === index || undefined,
      onMouseDown: (event: MouseEvent) => event.preventDefault(),
      onClick: () => onPick(index),
    }),
  };
}
