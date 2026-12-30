import { RadioGroup, RadioGroupIndicator, RadioGroupItem } from './shadcn/radio-group';
import { useId } from 'react';
import css from './ChoixCartes.module.css';
import { Icone } from './Icone';
import type { IconName } from './icons';

export interface ChoixCarte {
  value: string;
  label: string;
  hint?: string;
  icon?: IconName;
}
export interface ChoixCartesProps {
  /** Said above the cards, and the name of the group. */
  label: string;
  value: string;
  options: ChoixCarte[];
  /** `grid`: side by side as long as they fit (a type of document); `list`: one under the other (a template). */
  layout?: 'grid' | 'list';
  onChange: (value: string) => void;
}

/**
 * One choice among a few, each a card with its title and a line under it (20/12/2026): the radio group of Radix, as
 * shadcn/ui draws it, in the colours of Legarec. The arrows move from one card to the next and choose it.
 */
export function ChoixCartes({ label, value, options, layout = 'list', onChange }: ChoixCartesProps) {
  const id = useId();
  return (
    <div className={css.root}>
      <span id={id} className={css.legend}>
        {label}
      </span>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        onValueChange={onChange}
        className={css.group}
        data-layout={layout}
        // Counted here: in a form, each card has a hidden field beside it.
        data-pairs={layout === 'grid' && (options.length === 4 || options.length === 8) ? '' : undefined}
      >
        {options.map((option) => (
          <RadioGroupItem key={option.value} value={option.value} className={css.card}>
            {option.icon ? (
              <span className={css.icon}>
                <Icone icon={option.icon} size={18} />
              </span>
            ) : (
              <span aria-hidden className={css.dot}>
                <RadioGroupIndicator className={css.indicator} />
              </span>
            )}
            <span className={css.text}>
              <strong className={css.title}>{option.label}</strong>
              {option.hint && <span className={css.hint}>{option.hint}</span>}
            </span>
          </RadioGroupItem>
        ))}
      </RadioGroup>
    </div>
  );
}
