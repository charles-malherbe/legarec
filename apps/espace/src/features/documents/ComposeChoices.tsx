import { BoutonLibre, Icone, type IconName } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import type { KeyboardEvent, ReactNode } from 'react';
import css from './Compose.module.css';

export interface Choice<T extends string> {
  id: T;
  icon: IconName;
  label: string;
  hint: string;
  /** Beside the label: its kind, or « conseillé ». */
  mark?: ReactNode;
}

/** One line a choice, the arrows going from one to the next as in a native group. */
export function ComposeChoices<T extends string>({
  label,
  items,
  value,
  onPick,
}: {
  label: string;
  items: Choice<T>[];
  value: T | undefined;
  onPick: (id: T) => void;
}) {
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step || items.length === 0) return;
    event.preventDefault();
    const next = (items.findIndex((item) => item.id === value) + step + items.length) % items.length;
    onPick(items[next]!.id);
    event.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={css.rows} onKeyDown={move}>
      {items.map((item) => (
        <BoutonLibre
          key={item.id}
          role="radio"
          tabIndex={value === item.id ? 0 : -1}
          aria-checked={value === item.id}
          className={`${css.choice} ${css.line}`}
          onClick={() => onPick(item.id)}
        >
          <Icone icon={item.icon} size={18} />
          <span className={layout.text}>
            <span className={css.name}>
              <strong>{item.label}</strong> {item.mark}
            </span>
            <span className={layout.hint}>{item.hint}</span>
          </span>
        </BoutonLibre>
      ))}
    </div>
  );
}
