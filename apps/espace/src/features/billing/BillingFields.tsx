import { centsMark } from '@legarec/contracts';
import { Case, Champ, ChampNombre } from '@legarec/ui';
import css from './Billing.module.css';

/**
 * The fields of « Créer depuis un modèle » typed as what they hold (03/12/2026): a rate, an amount, a date, a duration
 * from a list. What is saved stays the text the contract prints (« 8 % HT », « 01/01/2027 », « 12 mois, reconductible »).
 */
const MONTHS = ['6 mois', '12 mois', '24 mois', '36 mois'];
const NOTICES = ['1 mois', '2 mois', '3 mois', '6 mois'];
const PLANS = ['jusqu’à 3 mois', 'jusqu’à 6 mois', 'jusqu’à 12 mois'];
/**
 * The number written in a term (« 8,5 % HT » → « 8,5 », « 15.50 € HT » → « 15.50 »), with the separator of its kind: the
 * comma of a rate, the separator chosen by the firm for an amount (the point by default, 14/12/2026); the other one,
 * typed or written in an old draft, is read too.
 */
const numberIn = (value: string, separator: ',' | '.') => /\d+(?:[,.]\d*)?/u.exec(value)?.[0]?.replace(/[,.]/u, separator) ?? '';
const decimal = (typed: string, separator: ',' | '.') => typed.replace(/[^\d,.]/gu, '').replace(/[,.]/u, separator);
const isoOf = (day: string) => {
  const found = /^(\d{2})\/(\d{2})\/(\d{4})$/u.exec(day);
  return found ? `${found[3]}-${found[2]}-${found[1]}` : '';
};
const frenchOf = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
/** A value of the list, kept when it was written otherwise (an old draft). */
const options = (list: string[], current: string) => (list.includes(current) || !current ? list : [current, ...list]);

export function ContractTermField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  switch (id) {
    case 'rate':
      return (
        <ChampNombre
          label={label}
          allowDecimal
          decimalScale={2}
          min={0}
          max={100}
          suffix="% HT"
          value={numberIn(value, ',')}
          onChange={(typed) => onChange(`${decimal(typed, ',')} % HT`)}
        />
      );
    case 'fee':
      return (
        <ChampNombre
          label={label}
          kind="amount"
          min={0}
          max={99999.99}
          suffix="€ HT"
          value={numberIn(value, centsMark())}
          onChange={(typed) => onChange(`${decimal(typed, centsMark())} € HT`)}
        />
      );
    case 'start':
      return <Champ label={label} type="date" value={isoOf(value)} onChange={(day) => onChange(frenchOf(day))} />;
    case 'term': {
      const [months = '12 mois', renewal] = value.split(', ');
      const renewed = renewal !== 'non reconductible';
      const write = (next: string, again: boolean) => onChange(`${next}, ${again ? 'reconductible' : 'non reconductible'}`);
      return (
        <div className={css.termRow}>
          <Champ label={label} type="select" value={months} options={options(MONTHS, months)} onChange={(next) => write(next, renewed)} />
          <Case label="Reconductible" checked={renewed} onToggle={(again) => write(months, again)} />
        </div>
      );
    }
    case 'notice':
      return <Champ label={label} type="select" value={value} options={options(NOTICES, value)} onChange={onChange} />;
    case 'plan':
      return <Champ label={label} type="select" value={value} options={options(PLANS, value)} onChange={onChange} />;
    default:
      return <Champ label={label} value={value} onChange={onChange} />;
  }
}
