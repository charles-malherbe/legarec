import { Popover } from 'radix-ui';
import { useEffect, useId, useRef, useState } from 'react';
import champ from './Champ.module.css';
import css from './ChampChoix.module.css';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import { useListe } from './liste';
import type { LayoutProps } from './types';

export interface Choix {
  value: string;
  label: string;
  /** Said under the label, and searched as well: a reference, a SIREN, a creditor. */
  hint?: string;
}
export interface ChampChoixProps extends LayoutProps {
  label: string;
  /** The value of the option chosen; '' when none is. */
  value: string;
  options: Choix[];
  onChange: (value: string) => void;
  /** A long list asks the API as one types: `options` is then what it answers, and nothing is filtered here. */
  onSearch?: (text: string) => void;
  /** While the API is asked. */
  loading?: boolean;
  /** The label of `value` when it may be missing from `options` (a list that follows what is typed). */
  selectedLabel?: string;
  placeholder?: string;
  help?: string;
  error?: string;
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  hideLabel?: boolean;
  size?: 'md' | 'lg';
  /** Said when nothing matches. */
  emptyText?: string;
}

/** Options drawn at most: beyond, a sentence asks to type more. */
export const CHOIX_MAX = 50;
/** Without accents nor capitals: « depot » finds « Dépôt ». */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
/** Every word typed, anywhere in the label or under it. */
export function filtrerChoix(options: Choix[], typed: string): Choix[] {
  const words = plain(typed).split(/\s+/u).filter(Boolean);
  if (words.length === 0) return options;
  return options.filter((option) => {
    const text = plain(`${option.label} ${option.hint ?? ''}`);
    return words.every((word) => text.includes(word));
  });
}

/**
 * A choice among many, found by typing (11/12/2026; a field and a Radix popover with our own list since 19/12/2026, in
 * place of Mantine's Combobox): a creditor, a debtor, an officer, a template. Unlike the proposals of `Champ`, only an option may be chosen: what is typed and left without choosing is
 * forgotten. Arrows and Entrée choose, Échap closes; an emptied field chooses nothing again, unless it is required.
 */
export function ChampChoix(props: ChampChoixProps) {
  const id = useId();
  const { label, value, options, help, error, onSearch } = props;
  // Null while nothing is being typed: the field then shows what is chosen.
  const [typed, setTyped] = useState<string | null>(null);
  // The option chosen last, for a list that no longer holds it.
  const [last, setLast] = useState<Choix | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const chosen = options.find((option) => option.value === value) ?? (last?.value === value ? last : undefined);
  const chosenLabel = chosen?.label ?? (value ? props.selectedLabel : undefined) ?? '';
  const found = onSearch ? options : filtrerChoix(options, typed ?? '');
  const shown = found.slice(0, CHOIX_MAX);
  const describedBy = error ? `${id}-err` : help ? `${id}-help` : undefined;
  const keys = shown.map((option) => option.value).join('\n');
  const pick = (index: number) => {
    const option = shown[index];
    if (!option) return;
    setLast(option);
    setTyped(null);
    if (option.value !== value) props.onChange(option.value);
    onSearch?.('');
    liste.close();
  };
  const liste = useListe({ count: shown.length, onPick: pick, current: shown.findIndex((option) => option.value === value) });
  const { open, choose } = liste;
  // What is typed chooses the first option that matches: Entrée takes it, as in the search of the Topbar.
  useEffect(() => {
    if (open && typed) choose(0);
  }, [open, typed, keys, choose]);
  const note =
    shown.length === 0
      ? props.loading
        ? 'Recherche…'
        : (props.emptyText ?? 'Aucun résultat.')
      : found.length > CHOIX_MAX
        ? `${CHOIX_MAX} premiers résultats sur ${found.length.toLocaleString('fr-FR')} : précisez votre recherche.`
        : '';
  const leave = () => {
    liste.close();
    // Emptied: nothing is chosen any more, when that is allowed.
    if (typed === '' && value && !props.required) props.onChange('');
    if (typed !== null) {
      setTyped(null);
      onSearch?.('');
    }
  };
  return (
    <div className={champ.root} style={props.layout}>
      {!props.hideLabel && (
        <label htmlFor={id} className={champ.label}>
          {label}
          {props.required && (
            <span aria-hidden className={champ.required}>
              {' '}
              *
            </span>
          )}
          {props.optional && !props.required && <span className={champ.optional}> (facultatif)</span>}
        </label>
      )}
      <div className={champ.row}>
        <Popover.Root open={open} onOpenChange={(next) => (next ? liste.show() : liste.close())}>
          <Popover.Anchor asChild>
            <div ref={anchor} className={champ.wrapper}>
              <input
                id={id}
                {...liste.fieldProps('combobox')}
                className={`${champ.input} ${css.input}`}
                aria-autocomplete="list"
                aria-label={props.hideLabel ? label : undefined}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy}
                data-invalid={error ? true : undefined}
                data-size={props.size ?? 'md'}
                value={typed ?? chosenLabel}
                placeholder={props.placeholder ?? 'Choisir ou rechercher…'}
                disabled={props.disabled}
                required={props.required}
                autoComplete="off"
                spellCheck={false}
                maxLength={200}
                onChange={(event) => {
                  setTyped(event.currentTarget.value);
                  onSearch?.(event.currentTarget.value.trim());
                  liste.show();
                }}
                onClick={liste.show}
                onFocus={(event) => {
                  // Typing replaces what is chosen.
                  event.currentTarget.select();
                  liste.show();
                }}
                onBlur={leave}
              />
            </div>
          </Popover.Anchor>
          {/* Out of the card, which hides what overflows it, and above a confirmation; as wide as the field. */}
          <Popover.Portal>
            <Popover.Content
              // A list under a field, not a window: the role of the list is the listbox inside.
              role="presentation"
              className={`${champ.dropdown} ${css.popover}`}
              align="start"
              sideOffset={4}
              collisionPadding={8}
              style={{ zIndex: 450, width: 'var(--radix-popper-anchor-width)' }}
              onOpenAutoFocus={(event) => event.preventDefault()}
              onCloseAutoFocus={(event) => event.preventDefault()}
              onInteractOutside={(event) => {
                if (anchor.current?.contains(event.target as Node)) event.preventDefault();
              }}
            >
              <div id={liste.listId} role={shown.length === 0 ? 'presentation' : 'listbox'} aria-label={`Choix : ${label}`}>
                {shown.map((option, index) => (
                  <div
                    key={option.value}
                    {...liste.optionProps(index)}
                    aria-selected={option.value === value}
                    data-combobox-active={option.value === value || undefined}
                    className={champ.option}
                  >
                    <span>
                      <TexteIdentifiants text={option.label} />
                    </span>
                    {option.hint && (
                      <span className={champ.optionHint}>
                        <TexteIdentifiants text={option.hint} />
                      </span>
                    )}
                  </div>
                ))}
              </div>
              {note && (
                <div aria-hidden className={css.note}>
                  {note}
                </div>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <span aria-hidden className={css.chevron}>
          <Icone icon="chevron-down" size={16} />
        </span>
      </div>
      {/* Said as one types: what is found, and what Entrée would take. */}
      <span aria-live="polite" className={css.said}>
        {open && typed ? note || `${shown.length} résultat${shown.length > 1 ? 's' : ''}. Entrée pour choisir ${shown[0]?.label ?? ''}.` : ''}
      </span>
      {help && !error && (
        <span id={`${id}-help`} className={champ.help}>
          <TexteIdentifiants text={help} />
        </span>
      )}
      {error && (
        <span id={`${id}-err`} role="alert" className={champ.error}>
          <Icone icon="alert" size={14} />
          {error}
        </span>
      )}
    </div>
  );
}
