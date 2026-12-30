import { companyName } from '@legarec/contracts';
import { AffichageCompact, Badge, ElementListe, EtatListe, ListeElements } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { use } from 'react';
import { counted } from '../../shared/groupAction';
import type { FolderRowsProps } from './DraftsFolder';
import { AUTO_STATUS, type AutomaticEmail } from './mailbox';
import panes from './MailWindow.module.css';
import { ListHead } from './parts';
import { ResendImport } from './ResendImport';

/** The reminders sent by Resend over the last 30 days, with what became of each. */
export function AutomaticFolder({ items, failed, onRetry, searching, onClear }: FolderRowsProps<AutomaticEmail>) {
  return (
    <section aria-label="Relances automatiques" className={use(AffichageCompact) ? `${layout.card} ${panes.wide}` : undefined}>
      <ListHead title="Relances auto.">{!!items?.length && counted(items.length, 'e-mail')}</ListHead>
      <ResendImport />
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
