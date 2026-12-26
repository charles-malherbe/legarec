import { caseLabel, companyName, formatCents, fullName, letterRecipients, letterTotals, type LetterRecipient } from '@legarec/contracts';
import { Champ, TexteIdentifiants, useDebouncedValue } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../app/api';
import css from './Documents.module.css';

const SHOWN = 6;
/** The debtor as it is shown: a person « Marie DUBREUIL », a company never all in capitals. */
export const debtorName = (recipient: Pick<LetterRecipient, 'name' | 'isIndividual'>) =>
  recipient.isIndividual ? fullName(recipient.name) : companyName(recipient.name);
/** Lower case, without accents, cut on anything that is not a letter or a digit. */
const searchWords = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const matches = (item: LetterRecipient, words: string[]) => {
  const parts = searchWords([item.name, item.creditor, item.reference, item.register?.siret ?? '', ...item.invoices.map((one) => one.number)].join(' '));
  return words.every((word) => parts.some((part) => part.startsWith(word)));
};

/** The debtors asked of the API (26/12/2026): the words, or the case, in the body and never in the address. */
export const useRecipients = (asked: { query: string } | { caseId: string } | null) =>
  useQuery({
    queryKey: ['letter-recipients', asked],
    queryFn: () => api(letterRecipients, '/documents/compose/recipients', { method: 'POST', body: asked }),
    enabled: asked !== null,
    gcTime: 60_000,
    retry: false,
  });

/**
 * Whom the letter goes to: the most recent cases at once, and any other found by name, creditor, reference or invoice. What
 * is already here answers without waiting; the API completes it.
 */
export function RecipientPicker({
  recent,
  chosen,
  onChoose,
}: {
  recent: LetterRecipient[];
  chosen: LetterRecipient | null;
  onChoose: (item: LetterRecipient) => void;
}) {
  const [query, setQuery] = useState('');
  const words = searchWords(query);
  const [asked] = useDebouncedValue(query.trim(), 200);
  const searched = useRecipients(asked.length >= 2 ? { query: asked } : null);
  const waiting = words.length > 0 && query.trim().length >= 2 && (asked !== query.trim() || searched.isFetching);
  const local = words.length > 0 ? recent.filter((item) => matches(item, words)) : recent;
  const further = words.length > 0 && !waiting ? (searched.data?.items ?? []).filter((item) => !local.some((one) => one.caseId === item.caseId)) : [];
  const found = [...local, ...further];
  const shown = found.slice(0, SHOWN);
  // Without a search, the chosen one is always in view.
  if (words.length === 0 && chosen && !shown.some((item) => item.caseId === chosen.caseId)) shown.splice(SHOWN - 1, 1, chosen);
  return (
    <>
      <Champ label="Rechercher un débiteur" hideLabel type="search" value={query} placeholder="Débiteur, créancier, référence ou facture" onChange={setQuery} />
      <div className={css.rows}>
        {shown.map((item) => (
          <button
            key={item.caseId}
            type="button"
            aria-pressed={item.caseId === chosen?.caseId}
            className={`${css.choice} ${css.row}`}
            onClick={() => onChoose(item)}
          >
            <span className={css.recipient}>
              <span className={layout.text}>
                <strong>{debtorName(item)}</strong>
                <span className={layout.hint}>
                  {companyName(item.creditor)} · {`${item.invoices.length}\u00a0${item.invoices.length > 1 ? 'factures' : 'facture'}`} ·{' '}
                  <TexteIdentifiants text={caseLabel(item.register?.siret, item.reference)} />
                </span>
              </span>
              <strong className={layout.num}>{formatCents(letterTotals(item, false).principal)}</strong>
            </span>
          </button>
        ))}
      </div>
      <p className={layout.hint} role="status">
        {found.length > shown.length
          ? `Les ${shown.length} premiers sont affichés : précisez la recherche pour voir les autres.`
          : found.length === 0
            ? waiting
              ? 'Recherche dans tous vos dossiers…'
              : 'Aucun débiteur ne correspond à cette recherche.'
            : null}
      </p>
    </>
  );
}
