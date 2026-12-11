import { formatDate, portalAgreement, portalDocuments, portalReports } from '@legarec/contracts';
import { Badge, Bouton, EtatListe, usePages } from '@legarec/ui';
import css from '../app/Portal.module.css';
import { useApi, useDownload, usePreparedPdf } from '../app/data';

/** « Rapports mensuels » (lot P): the statement of each month, in PDF or CSV, from the reporting day of the mandate. */
function MonthlyReports() {
  const { data, error, refetch } = useApi(portalReports, '/portal/reports');
  const save = useDownload();
  const { prepare, pending } = usePreparedPdf();
  const pages = usePages(data?.items ?? [], 'rapports', 'Pagination des rapports mensuels');
  return (
    <section className={css.panel} data-flush aria-labelledby="rapports-titre">
      <h2 id="rapports-titre">Rapports mensuels</h2>
      {!data ? (
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      ) : data.items.length === 0 ? (
        <EtatListe kind="empty" title="Aucun rapport" text="Votre premier rapport mensuel apparaîtra ici." />
      ) : (
        <ul className={css.activity}>
          {pages.shown.map((item) => (
            <li key={item.month}>
              <Badge label="PDF" tone="marine" />
              <span className={css.lines}>
                <strong>{item.name}</strong>
                <small>{item.available ? 'PDF ou CSV' : `Disponible le ${formatDate(item.availableOn)}`}</small>
              </span>
              <span className={css.when}>
                <Bouton
                  variant="link"
                  size="sm"
                  label="PDF"
                  ariaLabel={`PDF : ${item.name}`}
                  disabled={!item.available}
                  loading={pending === item.month}
                  onPress={() =>
                    void prepare(item.month, '/portal/statement/pdf', { from: item.from, to: item.to }, (id) => `/portal/statement/pdfs/${id}/file`)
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
              </span>
            </li>
          ))}
        </ul>
      )}
      {pages.bar}
    </section>
  );
}

/** « Convention de mandat signée » (question 198): the one the firm put on the page of this creditor. */
function Agreement() {
  const { data, error, refetch } = useApi(portalAgreement, '/portal/agreement');
  const save = useDownload();
  return (
    <section className={css.panel} data-flush aria-labelledby="convention-titre">
      <h2 id="convention-titre">Convention de mandat</h2>
      {!data ? (
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      ) : !data.agreement ? (
        <EtatListe kind="empty" title="Aucune convention" text="Votre convention de mandat signée apparaîtra ici dès que le cabinet l’aura déposée." />
      ) : (
        <ul className={css.activity}>
          <li>
            <Badge label="PDF" tone="marine" />
            <span className={css.lines}>
              <strong>Convention de mandat signée</strong>
              <small>PDF · {formatDate(data.agreement.on)}</small>
            </span>
            <span className={css.when}>
              <Bouton
                variant="link"
                size="sm"
                label="Télécharger"
                ariaLabel="Télécharger : Convention de mandat signée"
                onPress={() => void save('/portal/agreement/file')}
              />
            </span>
          </li>
        </ul>
      )}
    </section>
  );
}

export function DocumentsPage() {
  const { data, error, refetch } = useApi(portalDocuments, '/portal/documents');
  const save = useDownload();
  // By pages, as everywhere else (11/12/2026).
  const pages = usePages(data?.items ?? [], 'documents', 'Pagination des documents partagés');
  return (
    <>
      <div className={css.heading}>
        <div>
          <h1>Relevés et rapports</h1>
          <p>Vos rapports mensuels, votre convention de mandat et les documents que le cabinet partage sur vos dossiers.</p>
        </div>
      </div>
      <MonthlyReports />
      <section className={css.panel} data-flush aria-labelledby="documents-titre">
        <h2 id="documents-titre">Documents partagés</h2>
        {!data ? (
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        ) : data.items.length === 0 ? (
          <EtatListe kind="empty" title="Aucun document" text="Vos relevés et rapports apparaîtront ici." />
        ) : (
          <ul className={css.activity}>
            {pages.shown.map((item) => (
              <li key={item.id}>
                <Badge label={item.extension} tone="marine" />
                <span className={css.lines}>
                  <strong>{item.name}</strong>
                  <small>{item.meta}</small>
                </span>
                <span className={css.when}>
                  <Bouton
                    variant="link"
                    size="sm"
                    label="Télécharger"
                    ariaLabel={`Télécharger : ${item.name}`}
                    disabled={!item.available}
                    onPress={() => void save(`/portal/documents/${item.id}/file`)}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}
        {pages.bar}
      </section>
      <Agreement />
    </>
  );
}
