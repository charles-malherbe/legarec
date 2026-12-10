import { caseExchangeList, companyName, DELIVERY_LABELS, fullName, type CaseExchangeItem } from '@legarec/contracts';
import { download, saveFile } from '@legarec/platform';
import { Badge, Bouton, Pagination, Tableau, useToast } from '@legarec/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { api } from '../../app/api';
import { soonAt } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
import { listState } from '../../shared/listState';
import { CHANNEL, DELIVERY, THREAD_PAGES } from './exchangeBadges';

/** « Marie DUBREUIL » for a person, a company never all in capitals. */
const debtorOf = (row: CaseExchangeItem) => (row.isIndividual ? fullName(row.debtor) : companyName(row.debtor));

/**
 * « Échanges » of Débiteurs (10/12/2026): the letters, simple or registered, the e-mails and the SMS of all the cases the
 * account reads, as the page of each case shows them. The API decides which; the search goes in the body.
 */
export function CaseExchangesTab({
  params,
  query,
  page,
  size,
  onPage,
  onSize,
  onClear,
}: {
  params: URLSearchParams;
  query: string;
  page: number;
  size: number;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
  onClear: () => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const path = `/cases/exchanges?${params}&page=${page}&size=${size}`;
  const { data, isPending, error, refetch } = useQuery({
    queryKey: [path, query],
    queryFn: () => api(caseExchangeList, path, { method: 'POST', body: { query } }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.items ?? [];
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucun échange',
    emptyText: 'Les courriers, e-mails et SMS des dossiers apparaissent ici dès leur envoi ou leur réception.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par débiteur, référence, numéro de suivi ou adresse.',
    errorTitle: 'Impossible de charger les échanges',
    onRetry: () => void refetch(),
    onClear,
  });
  // The signed acknowledgment of a registered letter (question 316), by the route of the page of the case.
  const saveAcknowledgment = async (id: string) => {
    try {
      const { blob, name } = await download(`/documents/${encodeURIComponent(id)}/file`);
      saveFile(blob, name);
    } catch {
      toast({ message: 'L’accusé de réception n’a pas pu être téléchargé. Réessayez dans un instant.' });
    }
  };
  return (
    <section aria-label="Liste des échanges" className={layout.card}>
      <Tableau
        caption="Échanges"
        hideCaption
        tight
        bordered={false}
        rows={rows}
        rowId={(row) => row.id}
        rowLabel={(row) => `${CHANNEL[row.channel].label} · ${debtorOf(row)}`}
        state={state}
        columns={[
          { key: 'date', label: 'Date', value: (row) => ({ text: row.date }) },
          {
            key: 'debtor',
            label: 'Débiteur',
            render: (row) => (
              <span className={layout.text}>
                <Link to={`/debiteurs/${row.caseId}?onglet=echanges`} className={layout.strong}>
                  {debtorOf(row)}
                </Link>
                <span className={layout.hint}>{row.reference}</span>
              </span>
            ),
          },
          { key: 'creditor', label: 'Créancier', value: (row) => companyName(row.creditor) },
          { key: 'channel', label: 'Canal', render: (row) => <Badge label={CHANNEL[row.channel].label} tone={CHANNEL[row.channel].tone} /> },
          {
            key: 'subject',
            label: 'Objet ou extrait',
            render: (row) => (
              <span className={layout.text}>
                <strong className={layout.strong}>{row.title}</strong>
                {row.text && <span className={layout.muted}>{row.text}</span>}
              </span>
            ),
          },
          { key: 'author', label: 'Auteur', value: (row) => row.author ?? '—' },
          {
            key: 'state',
            label: 'État',
            render: (row) =>
              row.delivery ? (
                <Badge label={DELIVERY_LABELS[row.delivery]} tone={DELIVERY[row.delivery]} variant="outline" />
              ) : (
                <Badge label="Reçu" tone="info" variant="outline" />
              ),
          },
          {
            key: 'tracking',
            label: 'Suivi',
            render: (row) => (
              <span className={layout.text}>
                {row.tracking && <span>N° {row.tracking}</span>}
                {row.acknowledgmentId && (
                  <Bouton variant="link" size="sm" label="Voir l’accusé de réception" onPress={() => void saveAcknowledgment(row.acknowledgmentId!)} />
                )}
                {row.thread && !soonAt(THREAD_PAGES[row.thread.kind]) && (
                  <Bouton
                    variant="link"
                    size="sm"
                    label="Ouvrir la conversation"
                    onPress={() => void navigate(THREAD_PAGES[row.thread!.kind], { state: { conversation: row.thread!.id } })}
                  />
                )}
                {!row.tracking && !row.acknowledgmentId && !row.thread && '—'}
              </span>
            ),
          },
        ]}
      />
      {!state && data && (
        <>
          {data.limited && (
            <p className={layout.hint} style={{ padding: 'var(--sp-3) var(--sp-5)' }}>
              Les échanges les plus anciens ne sont pas tous lus : choisissez une période plus courte ou un canal.
            </p>
          )}
          <Pagination total={data.total} page={page} size={size} unit="échanges" label="Pagination des échanges" onPage={onPage} onSize={onSize} />
        </>
      )}
    </section>
  );
}
