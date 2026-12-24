import { centsMark } from '@legarec/contracts';
import { DateField, Select, Toggle } from '../../ui/forms';
import { Field } from '../../ui/kit';
import { decimal, frenchOf, isoOf, MONTHS, NOTICES, numberIn, PLANS, type Term } from './templates';

/** A value of the list, kept when it was written otherwise (an old draft). */
const options = (list: string[], current: string) => (list.includes(current) || !current ? list : [current, ...list]).map((value) => ({ value, label: value }));

/** A term of a contract, typed as what it holds; what is saved stays the text that the contract prints (« 8 % HT », « 01/01/2027 »). */
export function TermField({ term: { id, label, value }, onChange }: { term: Term; onChange: (value: string) => void }) {
  switch (id) {
    case 'rate':
      return (
        <Field
          label={`${label} (% HT)`}
          keyboardType="decimal-pad"
          maxLength={6}
          value={numberIn(value, ',')}
          onChangeText={(typed) => onChange(`${decimal(typed, ',')} % HT`)}
        />
      );
    case 'fee':
      return (
        <Field
          label={`${label} (€ HT)`}
          keyboardType="decimal-pad"
          maxLength={8}
          value={numberIn(value, centsMark())}
          onChangeText={(typed) => onChange(`${decimal(typed, centsMark())} € HT`)}
        />
      );
    case 'start':
      return <DateField label={label} value={isoOf(value)} onChange={(day) => onChange(frenchOf(day))} />;
    case 'term': {
      const [months = '12 mois', renewal] = value.split(', ');
      const renewed = renewal !== 'non reconductible';
      const write = (next: string, again: boolean) => onChange(`${next}, ${again ? 'reconductible' : 'non reconductible'}`);
      return (
        <>
          <Select label={label} value={months} options={options(MONTHS, months)} onChange={(next) => write(next, renewed)} />
          <Toggle label="Reconductible" value={renewed} onChange={(again) => write(months, again)} />
        </>
      );
    }
    default:
      return <Select label={label} value={value} options={options(id === 'notice' ? NOTICES : PLANS, value)} onChange={onChange} />;
  }
}
