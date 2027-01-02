import { BODACC_LEVELS, CASE_GAP_LABELS, caseLabel, formatCents, fullName, type CaseListItem } from '@legarec/contracts';
import { BODACC_TONE } from '@legarec/espace/src/features/cases/BodaccCard';
import { debtorName } from '@legarec/espace/src/features/cases/caseList';
import { STATUS_TONE } from '@legarec/espace/src/features/dashboard/DashboardPage';
import { Avatar, Badge, EtatListe, Icone, TexteIdentifiants, type EtatListeProps } from '@legarec/ui';
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import css from './DebtorList.module.css';
import { moved, type Sort, type SortKey } from './rows';

export interface DebtorListProps {
  rows: CaseListItem[];
  /** How many the filters match, when the service sent only the first ones. */
  total: number;
  /** Loading, failed, nothing found, nothing yet: said in place of the rows. */
  state?: EtatListeProps;
  /** The cases ticked, for who may act on several at once; `canSelect`: those the role may act on. */
  selection?: { selected: string[]; onChange: (ids: string[]) => void; canSelect?: (row: CaseListItem) => boolean };
  /** The debtor shown beside the list. */
  chosenId?: string;
  onChoose: (row: CaseListItem) => void;
  onOpen: (row: CaseListItem) => void;
  sort: Sort | null;
  onSort: (key: SortKey) => void;
  /** The blanks are being looked for: each row says what it lacks. */
  gaps?: boolean;
  /** The pages of the list, in place of the count at its foot. */
  pages?: ReactNode;
}

const HEADS: { col: string; label: string; sort?: SortKey; right?: boolean }[] = [
  { col: 'name', label: 'Débiteur', sort: 'name' },
  { col: 'id', label: 'Identifiant' },
  { col: 'invoices', label: 'Factures' },
  { col: 'amount', label: 'Montant dû', sort: 'amount', right: true },
  { col: 'late', label: 'Retard', sort: 'late', right: true },
  { col: 'status', label: 'Statut' },
  { col: 'risk', label: 'Score de risque', sort: 'risk' },
  { col: 'next', label: 'Prochaine action' },
  { col: 'officer', label: 'Suivi' },
];
const identifierOf = (row: CaseListItem) => {
  const label = caseLabel(row.identifier, row.reference);
  // A person has no SIRET: the number of the case, then what they are.
  return caseLabel(row.identifier, '') === '' && row.identifier ? `${label} · ${row.identifier}` : label;
};

/**
 * The list of the debtors as a software shows one (28/12/2026): one line a debtor under titles that stay in view, as many
 * columns as the window has room for, its own scroll. A click chooses a row, two open its case; the arrows go through the
 * rows, Entrée opens, Espace ticks, Ctrl + A ticks them all, Échap unticks. The name stays a link: a right click on a row
 * finds the case it leads to (feel.ts).
 */
export function DebtorList({ rows, total, state, selection, chosenId, onChoose, onOpen, sort, onSort, gaps, pages }: DebtorListProps) {
  const body = useRef<HTMLTableSectionElement>(null);
  const selected = selection?.selected ?? [];
  const selectable = selection ? rows.filter((row) => selection.canSelect?.(row) ?? true) : [];
  const all = selectable.length > 0 && selectable.every((row) => selected.includes(row.id));
  const some = selectable.some((row) => selected.includes(row.id));
  const at = rows.findIndex((row) => row.id === chosenId);
  const toggle = (row: CaseListItem) => {
    if (!selection || !selectable.includes(row)) return;
    selection.onChange(selected.includes(row.id) ? selected.filter((id) => id !== row.id) : [...selected, row.id]);
  };
  const header = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (header.current) header.current.indeterminate = some && !all;
  }, [some, all]);

  const focusRow = (index: number) => body.current?.querySelector<HTMLElement>(`tr[data-at="${index}"]`)?.focus();
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: CaseListItem, index: number) => {
    // A key pressed in the checkbox or on the link is theirs.
    if (event.target !== event.currentTarget) return;
    const to = moved(rows.length, index, event.key);
    if (to !== null) {
      event.preventDefault();
      const next = rows[to];
      if (next) onChoose(next);
      focusRow(to);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      onOpen(row);
    } else if (event.key === ' ') {
      event.preventDefault();
      toggle(row);
    } else if (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey) && selection) {
      event.preventDefault();
      selection.onChange(selectable.map((item) => item.id));
    } else if (event.key === 'Escape' && selected.length > 0) {
      event.preventDefault();
      selection?.onChange([]);
    }
  };
  const onLink = (event: MouseEvent, row: CaseListItem) => {
    // The keyboard opens the page; the mouse chooses the row, as anywhere else on it.
    if (event.detail === 0 || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    onChoose(row);
  };

  return (
    <section aria-label="Liste des dossiers" data-panes="any" data-flush="" className={css.root}>
      {state ? (
        <div className={css.state}>
          <EtatListe {...state} />
        </div>
      ) : (
        <div className={css.scroll} data-scroll-root>
          <table className={css.table}>
            <caption className={css.hidden}>Dossiers</caption>
            <thead>
              <tr>
                {selection && (
                  <th scope="col" data-col="tick">
                    {selectable.length > 0 && (
                      <input
                        ref={header}
                        type="checkbox"
                        className={css.tick}
                        aria-label="Tout sélectionner"
                        checked={all}
                        onChange={() => selection.onChange(all ? [] : selectable.map((row) => row.id))}
                      />
                    )}
                  </th>
                )}
                {HEADS.map((head) => {
                  const mine = sort && head.sort === sort.key ? sort : null;
                  return (
                    <th
                      key={head.col}
                      scope="col"
                      data-col={head.col}
                      data-right={head.right || undefined}
                      aria-sort={mine ? (mine.down ? 'descending' : 'ascending') : undefined}
                    >
                      {head.sort ? (
                        <button type="button" className={css.sort} onClick={() => onSort(head.sort!)}>
                          {head.label}
                          <Icone icon={mine ? (mine.down ? 'chevron-down' : 'chevron-up') : 'selector'} size={14} />
                        </button>
                      ) : (
                        head.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody ref={body}>
              {rows.map((row, index) => {
                const name = debtorName(row);
                const ticked = selected.includes(row.id);
                const chosen = index === (at < 0 ? 0 : at);
                const late = row.status === 'OVERDUE' || row.status === 'FORMAL_NOTICE';
                return (
                  <tr
                    key={row.id}
                    data-at={index}
                    tabIndex={chosen ? 0 : -1}
                    aria-current={index === at ? 'true' : undefined}
                    aria-selected={selection ? ticked : undefined}
                    data-ticked={ticked || undefined}
                    onClick={() => onChoose(row)}
                    onDoubleClick={() => onOpen(row)}
                    onKeyDown={(event) => onKeyDown(event, row, index)}
                  >
                    {selection && (
                      <td data-col="tick" onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
                        {selectable.includes(row) && (
                          <input
                            type="checkbox"
                            className={css.tick}
                            tabIndex={-1}
                            aria-label={`Sélectionner ${name}`}
                            checked={ticked}
                            onChange={() => toggle(row)}
                          />
                        )}
                      </td>
                    )}
                    <th scope="row" data-col="name">
                      <span className={css.name}>
                        <Link to={`/debiteurs/${row.id}`} tabIndex={-1} className={css.link} onClick={(event) => onLink(event, row)}>
                          {name}
                        </Link>
                        {gaps && row.missing.length > 0 && (
                          <span className={css.soft}> · À compléter : {row.missing.map((gap) => CASE_GAP_LABELS[gap]).join(', ')}</span>
                        )}
                      </span>
                      {/* In a narrow window, what the columns hidden said, under the name. */}
                      <span className={css.under}>
                        <TexteIdentifiants text={identifierOf(row)} /> · {row.invoicesLabel}
                      </span>
                    </th>
                    <td data-col="id">
                      <TexteIdentifiants text={identifierOf(row)} />
                    </td>
                    <td data-col="invoices">{row.invoicesLabel}</td>
                    <td data-col="amount" data-right>
                      <strong>{formatCents(row.amount, { decimals: 'never' })}</strong>
                    </td>
                    <td data-col="late" data-right data-late={late || undefined}>
                      {row.daysLate === null ? '—' : `${row.daysLate} j`}
                    </td>
                    <td data-col="status">
                      <span className={css.badges}>
                        <Badge label={row.statusLabel} tone={STATUS_TONE[row.status]} size="sm" />
                        {row.companyCeased && <Badge label="Entreprise cessée" tone="danger" size="sm" />}
                      </span>
                    </td>
                    <td data-col="risk">
                      {row.bodaccScore !== null && row.bodaccLevel ? (
                        <Badge label={BODACC_LEVELS[row.bodaccLevel]} tone={BODACC_TONE[row.bodaccLevel]} size="sm" />
                      ) : (
                        <span className={css.soft}>{row.identifier === 'Particulier' ? 'Non applicable' : '—'}</span>
                      )}
                    </td>
                    <td data-col="next">
                      {row.nextAction || <span className={css.soft}>—</span>}
                      {row.nextDate && <span className={css.soft}> · {row.nextDate}</span>}
                    </td>
                    <td data-col="officer">
                      {row.officer ? <Avatar title={fullName(row.officer)} size={24} /> : <Badge label="À attribuer" tone="warning" size="sm" />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!state && pages && <div className={css.pages}>{pages}</div>}
      {!state && !pages && (
        <p className={css.foot}>
          <span role="status">
            {total > rows.length
              ? `Les ${rows.length} premiers débiteurs sur ${total.toLocaleString('fr-FR')} : précisez les filtres ou la recherche.`
              : `${rows.length} débiteur${rows.length > 1 ? 's' : ''}`}
            {selected.length > 0 && ` · ${selected.length} sélectionné${selected.length > 1 ? 's' : ''}`}
          </span>
          <span aria-hidden className={css.keys}>
            <kbd>↑</kbd> <kbd>↓</kbd> parcourir · <kbd>Entrée</kbd> ouvrir{selection && selectable.length > 0 && ' · '}
            {selection && selectable.length > 0 && (
              <>
                <kbd>Espace</kbd> cocher
              </>
            )}
          </span>
        </p>
      )}
    </section>
  );
}
