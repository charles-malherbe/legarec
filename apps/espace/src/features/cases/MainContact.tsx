import { addressParts, fullName, softCapitals, type CaseDetail } from '@legarec/contracts';
import layout from '@legarec/ui/layout.module.css';
import { initialsOf } from './CaseHeader';

const NO_CONTACT = 'Aucun interlocuteur';

/** The person to speak to, behind their initials (20/12/2026). Nobody named: said in words, never « Aucun INTERLOCUTEUR » (11/12/2026). */
export function ContactPerson({ data }: { data: CaseDetail }) {
  const { name, title } = data.mainContact;
  const person = name && name !== NO_CONTACT ? fullName(name) : '';
  return (
    <div className={layout.inline}>
      {person && (
        <span aria-hidden className={layout.initials}>
          {initialsOf(person)}
        </span>
      )}
      <div className={layout.text}>
        {person && <strong>{person}</strong>}
        {(title || !person) && <span className={layout.muted}>{[title, person ? '' : 'Contact principal non renseigné'].filter(Boolean).join(', ')}</span>}
      </div>
    </div>
  );
}

/** The street, then the postal code and the town, never all in capitals (11/12/2026). */
export function ContactAddress({ data }: { data: CaseDetail }) {
  const { address, postalCode, city } = addressParts(data.mainContact.address);
  return (
    <dl className={layout.stacked}>
      <div>
        <dt>Adresse</dt>
        <dd className={layout.text}>
          {address ? <span>{softCapitals(address)}</span> : null}
          {postalCode || city ? <span>{[postalCode, softCapitals(city)].filter(Boolean).join(' ')}</span> : null}
          {!address && !city ? '—' : null}
        </dd>
      </div>
    </dl>
  );
}
