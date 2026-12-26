import type { ReactNode } from 'react';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import { Information } from './Information';
import css from './Champ.module.css';
import type { LayoutProps } from './types';

/** The ids of the help and of the error of a field, as `aria-describedby` names them: the error replaces the help. */
export const describedByOf = (id: string, help?: string, error?: string) => (error ? `${id}-err` : help ? `${id}-help` : undefined);

/**
 * Label, help and error of a field built on another control of Mantine (`ChampNombre`, `ChampTelephone`), laid out as
 * `Champ` lays out its own: the same classes, the same ids for `aria-describedby`.
 */
export function CadreChamp(props: {
  id: string;
  label: string;
  /** A group of boxes is named by `aria-labelledby`: the label is then a text, not a `<label for>`. */
  labelAs?: 'label' | 'span';
  hideLabel?: boolean;
  required?: boolean;
  optional?: boolean;
  help?: string;
  /** Behind an « i » beside the label, as `info` of `Champ`. */
  info?: string;
  error?: string;
  /** Label, control and help centred in their column. */
  centered?: boolean;
  children: ReactNode;
  layout?: LayoutProps['layout'];
}) {
  const { id, label, help, error } = props;
  const Label = props.labelAs === 'span' ? 'span' : 'label';
  const name = (
    <Label id={`${id}-label`} htmlFor={Label === 'label' ? id : undefined} className={css.label}>
      {label}
      {props.required && (
        <span aria-hidden className={css.required}>
          {' '}
          *
        </span>
      )}
      {props.optional && !props.required && <span className={css.optional}> (facultatif)</span>}
    </Label>
  );
  return (
    <div className={css.root} style={props.layout} data-centered={props.centered || undefined}>
      {!props.hideLabel &&
        (props.info ? (
          <span className={css.labelRow}>
            {name}
            <Information title={label}>{props.info}</Information>
          </span>
        ) : (
          name
        ))}
      {props.children}
      {help && !error && (
        <span id={`${id}-help`} className={css.help}>
          <TexteIdentifiants text={help} />
        </span>
      )}
      {error && (
        <span id={`${id}-err`} role="alert" className={css.error}>
          <Icone icon="alert" size={14} />
          {error}
        </span>
      )}
    </div>
  );
}
