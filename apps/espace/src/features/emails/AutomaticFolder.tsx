import { companyName } from '@legarec/contracts';
import { ligneCliquable, Badge, EtatListe } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { Link } from 'react-router';
import { counted } from '../../shared/groupAction';
import type { FolderRowsProps } from './DraftsFolder';
import css from './Emails.module.css';
import { AUTO_STATUS, type AutomaticEmail } from './mailbox';
import { ListHead } from './parts';

/** The reminders sent by Resend over the last 30 days, with what became of each. */
export function AutomaticFolder({ items, failed, onRetry, searching, onClear }: FolderRowsProps<AutomaticEmail>) {
  return (
    <section aria-label="Relances automatiques">
      <ListHead title="Relances auto.">{!!items?.length && counted(items.length, 'e-mail')}</ListHead>
      {!items ? (
        <EtatListe kind={failed ? 'error' : 'loading'} onAction={onRetry} />
      ) : items.length === 0 ? (
        searching ? (
          <EtatListe kind="noresult" onAction={onClear} />
        ) : (
          <EtatListe kind="empty" title="Aucune relance automatique" text="Les envois des scénarios apparaissent ici." />
        )
      ) : (
        <ul className={`${layout.list} ${css.rows}`}>
          {items.map((item) => {
            const [status, tone] = AUTO_STATUS[item.status];
            return (
              <li key={item.id} {...ligneCliquable}>
                <span className={`${layout.text} ${layout.grow}`}>
                  <Link to={`/debiteurs/${item.caseId}`} className={`${layout.strong} ${css.wraps}`} data-opens>
                    {companyName(item.debtor)}
                  </Link>
                  <span className={layout.hint}>
                    {item.subject} · {companyName(item.creditor)} · {item.when}
                  </span>
                </span>
                <Badge label={status} tone={tone} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
