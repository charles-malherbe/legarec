import { formatCents, formatExact, formatDate, portalBilling, portalPayouts, statementPeriod, todayInParis } from '@legarec/contracts';
import { LigneChiffres, Bouton, Chiffre, EtatListe, Identifiant, Tableau, usePages, PageHeader } from '@legarec/ui';
import css from '../app/Portal.module.css';
import { useApi, useDownload, usePreparedPdf } from '../app/data';

export function PayoutsPage() {
  const { data, error, refetch } = useApi(portalPayouts, '/portal/payouts');
  // The year the API counts: the current one.
  const year = todayInParis().slice(0, 4);
  const save = useDownload();
  const { prepare, pending } = usePreparedPdf();
  const billing = useApi(portalBilling, '/portal/billing');
  const payouts = usePages(data?.items ?? [], 'reversements', 'Pagination des reversements');
  const invoices = usePages(billing.data?.items ?? [], 'factures et avoirs', 'Pagination des factures et avoirs');
  const periodOf = (id: string) => {
    const items = data?.items ?? [];
    return statementPeriod(
      items,
      items.findIndex((item) => item.id === id),
    );
  };
  const statementOf = (id: string) => {
    const { from, to } = periodOf(id);
    return `/portal/statement?from=${from}&to=${to}`;
  };
  return (
    <>
      <PageHeader title="Reversements" description="Ce que le cabinet vous verse" />
      {data?.rateLabel && <p className={css.hint}>{data.rateLabel}</p>}
      {!data ? (
        <div className={css.panel}>
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </div>
      ) : (
        <>
          <LigneChiffres label="Prochain reversement" cards>
            <div className={css.kpis}>
              <div className={css.kpi}>
                <span>Prochain reversement · {data.next.date}</span>
                <strong>
                  <Chiffre value={formatCents(data.next.net, { decimals: 'never' })} />
                </strong>
                <small>
                  {formatCents(data.next.collected, { decimals: 'never' })} encaissés − {formatCents(data.next.fee, { decimals: 'never' })} de commission
                </small>
              </div>
              <div className={css.kpi}>
                <span>Reversé en {year}</span>
                <strong>
                  <Chiffre value={formatCents(data.year.paid, { decimals: 'never' })} />
                </strong>
                <small>sur {formatCents(data.year.recovered, { decimals: 'never' })} recouvrés</small>
              </div>
              <div className={css.kpi}>
                <span>Commissions {year}</span>
                <strong>
                  <Chiffre value={formatCents(data.year.fees, { decimals: 'never' })} />
                </strong>
                {/* The rate of the creditor's own mandate (06/12/2026). */}
                <small>{data.rate === null ? 'sur les sommes recouvrées' : `${data.rate.toLocaleString('fr-FR')} % HT des sommes recouvrées`}</small>
              </div>
            </div>
          </LigneChiffres>
          <section aria-label="Historique des reversements" className={css.panel} data-flush>
            {data.items.length === 0 ? (
              <EtatListe kind="empty" title="Aucun reversement" text="Vos reversements apparaîtront ici." />
            ) : (
              <Tableau
                caption="Historique des reversements"
                hideCaption
                narrowCards
                bordered={false}
                rows={payouts.shown}
                rowId={(row) => row.id}
                columns={[
                  {
                    key: 'date',
                    label: 'Date',
                    render: (row) => (
                      <span className={css.pick}>
                        {row.date}
                        <small>{row.count} encaissements</small>
                      </span>
                    ),
                  },
                  { key: 'collected', label: 'Encaissé', align: 'right', render: (row) => formatExact(row.collected) },
                  { key: 'fee', label: 'Commission', align: 'right', render: (row) => `− ${formatExact(row.fee)}` },
                  { key: 'net', label: 'Net reversé', align: 'right', render: (row) => formatExact(row.net) },
                  {
                    key: 'statement',
                    label: 'Relevé',
                    render: (row) => (
                      <span className={css.inline}>
                        <Bouton
                          variant="link"
                          size="sm"
                          label="PDF"
                          ariaLabel={`PDF : relevé de reversement du ${row.date}`}
                          loading={pending === row.id}
                          onPress={() =>
                            void prepare(
                              `Relevé de reversement du ${row.date}`,
                              row.id,
                              '/portal/statement/pdf',
                              { ...periodOf(row.id), remittanceId: row.id },
                              (id) => `/portal/statement/pdfs/${id}/file`,
                            )
                          }
                        />
                        <Bouton variant="link" size="sm" label="CSV" ariaLabel={`CSV : relevé du ${row.date}`} onPress={() => void save(statementOf(row.id))} />
                      </span>
                    ),
                  },
                ]}
              />
            )}
            {payouts.bar}
          </section>
          <section aria-labelledby="factures-et-avoirs" className={css.panel} data-flush>
            <h2 id="factures-et-avoirs">Factures et avoirs</h2>
            {!billing.data ? (
              <EtatListe kind={billing.error ? 'error' : 'loading'} onAction={() => void billing.refetch()} />
            ) : billing.data.items.length === 0 ? (
              <EtatListe kind="empty" title="Aucune facture" text="Les factures de commission émises à chaque reversement apparaîtront ici." />
            ) : (
              <Tableau
                caption="Factures et avoirs"
                hideCaption
                narrowCards
                bordered={false}
                rows={invoices.shown}
                rowId={(row) => row.id}
                columns={[
                  {
                    key: 'number',
                    label: 'Numéro',
                    render: (row) => (
                      <span className={css.pick}>
                        <Identifiant value={row.number} />
                        <small>
                          {row.kind === 'CREDIT_NOTE' ? (
                            <>Avoir sur {row.corrects ? <Identifiant value={row.corrects} /> : 'une facture'}</>
                          ) : (
                            'Facture de commission'
                          )}
                        </small>
                      </span>
                    ),
                  },
                  { key: 'date', label: 'Date', render: (row) => formatDate(row.issuedOn) },
                  { key: 'net', label: 'Montant HT', align: 'right', render: (row) => formatCents(row.net, { decimals: 'always' }) },
                  { key: 'gross', label: 'Montant TTC', align: 'right', render: (row) => formatCents(row.gross, { decimals: 'always' }) },
                  {
                    key: 'pdf',
                    label: 'Document',
                    render: (row) => (
                      <Bouton
                        variant="link"
                        size="sm"
                        label="PDF"
                        ariaLabel={`PDF : ${row.kind === 'CREDIT_NOTE' ? 'avoir' : 'facture'} ${row.number}`}
                        loading={pending === row.id}
                        onPress={() =>
                          void prepare(
                            `${row.kind === 'CREDIT_NOTE' ? 'Avoir' : 'Facture'} ${row.number}`,
                            row.id,
                            `/portal/billing/${row.id}/pdf`,
                            undefined,
                            (id) => `/portal/billing/pdfs/${id}/file`,
                          )
                        }
                      />
                    ),
                  },
                ]}
              />
            )}
            {invoices.bar}
          </section>
        </>
      )}
    </>
  );
}
