import { Mentions } from '@mantine/core';
import { useId } from 'react';
import { CadreChamp, describedByOf } from './CadreChamp';
import css from './Champ.module.css';
import mentions from './ChampMentions.module.css';
import type { LayoutProps } from './types';

/** Someone who may be cited with « @ ». */
export interface PersonneCitable {
  id: string;
  name: string;
}
/** What is typed: `markup` to give back as `value`, `text` as the reader sees it (« @Marie Dubreuil »), and who is cited. */
export interface SaisieMentions {
  markup: string;
  text: string;
  mentions: string[];
}

export interface ChampMentionsProps extends LayoutProps {
  label: string;
  /** What `onChange` gave as `markup`; a text written before (without any citation) is read as it is. */
  value: string;
  onChange: (value: SaisieMentions) => void;
  /** Who « @ » offers, searched by their name. */
  people: PersonneCitable[];
  help?: string;
  error?: string;
  required?: boolean;
  rows?: number;
  maxLength?: number;
  autoFocus?: boolean;
  fieldId?: string;
}

/**
 * A text in which « @ » cites a colleague (Mentions of Mantine, 19/12/2026): the list of the people offered opens under the
 * caret and is searched as one types, accents ignored; a citation is written « @Marie Dubreuil » and shown highlighted.
 */
export function ChampMentions(props: ChampMentionsProps) {
  const auto = useId();
  const id = props.fieldId ?? auto;
  const { label, help, error } = props;
  return (
    <CadreChamp id={id} label={label} required={props.required} help={help} error={error} layout={props.layout}>
      <Mentions
        id={id}
        value={props.value}
        onChange={(payload) =>
          props.onChange({
            markup: payload.value,
            text: payload.plainTextValue,
            mentions: [...new Set(payload.mentions.map((mention) => mention.id))],
          })
        }
        minRows={props.rows ?? 3}
        autoFocus={props.autoFocus}
        maxLength={props.maxLength}
        required={props.required}
        error={error ? true : undefined}
        nothingFoundMessage="Aucun collègue ne correspond."
        a11ySuggestionsListLabel="Collègues à citer"
        comboboxProps={{ withinPortal: true, zIndex: 450, transitionProps: { duration: 0 } }}
        classNames={{
          wrapper: css.wrapper,
          input: `${css.input} ${mentions.input}`,
          highlight: mentions.highlight,
          dropdown: css.dropdown,
          option: css.option,
          nothingFound: mentions.empty,
        }}
        attributes={{ input: { 'aria-describedby': describedByOf(id, help, error), 'data-invalid': error ? true : undefined } }}
      >
        <Mentions.Mention trigger="@" withTrigger ignoreAccents data={props.people.map((person) => ({ id: person.id, display: person.name }))} />
      </Mentions>
    </CadreChamp>
  );
}
