import { formatDate, portalAgreement, portalDocuments, portalReports } from '@legarec/contracts';
import { Badge, Bouton, Carte, ElementListe, EtatListe, ListeElements, PageHeader, usePages } from '@legarec/ui';
import { useApi, useDownload, usePreparedPdf } from '../app/data';

/** « Rapports mensuels » (lot P): the statement of each month, in PDF or CSV, from the reporting day of the mandate. */
function MonthlyReports() {
  const { data, error, refetch } = useApi(portalReports, '/portal/reports');
  const save = useDownload();
  const { prepare, pending } = usePreparedPdf();
  const pages = usePages(data?.items ?? [], 'rapports', 'Pagination des rapports mensuels');
  return (
    <Carte region padding="none" title="Rapports mensuels">
      {!data ? (
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      ) : data.items.length === 0 ? (
        <EtatListe kind="empty" title="Aucun rapport" text="Votre premier rapport mensuel apparaîtra ici." />
      ) : (
        <ListeElements>
          {pages.shown.map((item) => (
            <ElementListe
              key={item.month}
              media={<Badge label="PDF" tone="marine" />}
              title={item.name}
              description={<>{item.available ? 'PDF ou CSV' : `Disponible le ${formatDate(item.availableOn)}`}</>}
              actions={
                <>
                  <Bouton
                    variant="link"
                    size="sm"
                    label="PDF"
                    ariaLabel={`PDF : ${item.name}`}
                    disabled={!item.available}
                    loading={pending === item.month}
                    onPress={() =>
                      void prepare(
                        item.name,
                        item.month,
                        '/portal/statement/pdf',
                        { from: item.from, to: item.to },
                        (id) => `/portal/statement/pdfs/${id}/file`,
                      )
                    }
                  />
                  <Bouton
                    variant="link"
                    size="sm"
                    label="CSV"
                    ariaLabel={`CSV : ${item.name}`}
                    disabled={!item.available}
                    onPress={() => void save(`/portal/statement?from=${item.from}&to=${item.to}`)}
                  />
                </>
              }
            />
          ))}
        </ListeElements>
      )}
      {pages.bar}
    </Carte>
  );
}

/** « Convention de mandat signée » (question 198): the one the firm put on the page of this creditor. */
function Agreement() {
  const { data, error, refetch } = useApi(portalAgreement, '/portal/agreement');
  const save = useDownload();
  return (
    <Carte region padding="none" title="Convention de mandat">
      {!data ? (
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      ) : !data.agreement ? (
        <EtatListe kind="empty" title="Aucune convention" text="Votre convention de mandat signée apparaîtra ici dès que le cabinet l’aura déposée." />
      ) : (
        <ListeElements>
          <ElementListe
            media={<Badge label="PDF" tone="marine" />}
            title="Convention de mandat signée"
            description={<>PDF · {formatDate(data.agreement.on)}</>}
            actions={
              <>
                <Bouton
                  variant="link"
                  size="sm"
                  label="Télécharger"
                  ariaLabel="Télécharger : Convention de mandat signée"
                  onPress={() => void save('/portal/agreement/file')}
                />
              </>
            }
          />
        </ListeElements>
      )}
    </Carte>
  );
}

export function DocumentsPage() {
  const { data, error, refetch } = useApi(portalDocuments, '/portal/documents');
  const save = useDownload();
  // By pages, as everywhere else (11/12/2026).
  const pages = usePages(data?.items ?? [], 'documents', 'Pagination des documents partagés');
  return (
    <>
      <PageHeader title="Relevés et rapports" description="Rapports mensuels, mandat et documents" />
      <MonthlyReports />
      <Carte region padding="none" title="Documents partagés">
        {!data ? (
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        ) : data.items.length === 0 ? (
          <EtatListe kind="empty" title="Aucun document" text="Vos relevés et rapports apparaîtront ici." />
        ) : (
          <ListeElements>
            {pages.shown.map((item) => (
              <ElementListe
                key={item.id}
                media={<Badge label={item.extension} tone="marine" />}
                title={item.name}
                description={item.meta}
                actions={
                  <>
                    <Bouton
                      variant="link"
                      size="sm"
                      label="Télécharger"
                      ariaLabel={`Télécharger : ${item.name}`}
                      disabled={!item.available}
                      onPress={() => void save(`/portal/documents/${item.id}/file`)}
                    />
                  </>
                }
              />
            ))}
          </ListeElements>
        )}
        {pages.bar}
      </Carte>
      <Agreement />
    </>
  );
}
