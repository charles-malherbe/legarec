import { firstNameCase, lastNameCase } from '@legarec/contracts';
import { Champ } from '@legarec/ui';
import { flushSync } from 'react-dom';
import css from './OwnMailbox.module.css';

export interface Name {
  firstName: string;
  lastName: string;
}
export const startingName = ({ firstName, lastName }: Name): Name => ({ firstName: firstNameCase(firstName), lastName: lastNameCase(lastName) });
export const trimmed = startingName;

/** While typing, the space before the next word stays. */
const typed = (rule: (value: string) => string) => (value: string) => {
  const text = rule(value);
  return text && /\s$/u.test(value) ? `${text} ` : text;
};
const upper = typed(lastNameCase);
const capital = typed(firstNameCase);

/** Who writes from a mailbox (26/12/2026, request of the user): « LAURENT », « Camille », whatever the keyboard gives. */
export function NameFields({ value, onChange }: { value: Name; onChange: (value: Name) => void }) {
  /** The letters change under the caret: it stays where it was, not at the end. */
  const keep = (next: Name) => {
    const field = document.activeElement;
    const at = field instanceof HTMLInputElement ? field.selectionStart : null;
    flushSync(() => onChange(next));
    if (at !== null) (field as HTMLInputElement).setSelectionRange(at, at);
  };
  const shown = [value.firstName, value.lastName].map((part) => part.trim()).filter(Boolean);
  return (
    <>
      <div className={css.servers}>
        <Champ label="Nom" value={value.lastName} maxLength={60} autocomplete="off" onChange={(name) => keep({ ...value, lastName: upper(name) })} />
        <Champ label="Prénom" value={value.firstName} maxLength={60} autocomplete="off" onChange={(name) => keep({ ...value, firstName: capital(name) })} />
      </div>
      <p className={css.seen}>
        {shown.length > 0
          ? `Vos correspondants verront « ${shown.join(' ')} » à côté de votre adresse.`
          : 'Vos correspondants verront seulement votre adresse.'}
      </p>
    </>
  );
}
