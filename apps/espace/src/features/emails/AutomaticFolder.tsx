import { companyName } from '@legarec/contracts';
import { Badge, ElementListe, EtatListe, ListeElements } from '@legarec/ui';
import { counted } from '../../shared/groupAction';
import type { FolderRowsProps } from './DraftsFolder';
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
        <ListeElements>
          {items.map((item) => {
            const [status, tone] = AUTO_STATUS[item.status];
            return (
              <ElementListe
                key={item.id}
                href={`/debiteurs/${item.caseId}`}
                title={companyName(item.debtor)}
                description={`${item.subject} · ${companyName(item.creditor)} · ${item.when}`}
                actions={<Badge label={status} tone={tone} />}
              />
            );
          })}
        </ListeElements>
      )}
    </section>
  );
}
