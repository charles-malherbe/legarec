import { formatCents, portalPayouts, statementPeriod } from '@legarec/contracts';
import { Bouton, EtatListe, Tableau } from '@legarec/ui';
import css from '../app/Portal.module.css';
import { useApi, useDownload, usePreparedPdf } from '../app/data';

export function PayoutsPage() {
  const { data, error, refetch } = useApi(portalPayouts, '/portal/payouts');
  const save = useDownload();
  const { prepare, pending } = usePreparedPdf();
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
      <div className={css.heading}>
        <div>
          <h1>Reversements</h1>
          <p>{data?.rateLabel ?? 'Sommes encaissées pour votre compte'}</p>
        </div>
      </div>
      {!data ? (
        <div className={css.panel}>
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </div>
      ) : (
        <>
          <section aria-label="Prochain reversement" className={css.kpis}>
            <div className={css.kpi}>
              <span>Prochain reversement · {data.next.date}</span>
              <strong>{formatCents(data.next.net, { decimals: 'never' })}</strong>
              <small>
                {formatCents(data.next.collected, { decimals: 'never' })} encaissés − {formatCents(data.next.fee, { decimals: 'never' })} de commission
              </small>
            </div>
            <div className={css.kpi}>
              <span>Reversé en 2026</span>
              <strong>{formatCents(data.year.paid, { decimals: 'never' })}</strong>
              <small>sur {formatCents(data.year.recovered, { decimals: 'never' })} recouvrés</small>
            </div>
            <div className={css.kpi}>
              <span>Commissions 2026</span>
              <strong>{formatCents(data.year.fees, { decimals: 'never' })}</strong>
              <small>8 % HT des sommes recouvrées</small>
            </div>
          </section>
          <section aria-label="Historique des reversements" className={css.panel} data-flush>
            {data.items.length === 0 ? (
              <EtatListe kind="empty" title="Aucun reversement" text="Vos reversements apparaîtront ici." />
            ) : (
              <Tableau
                caption="Historique des reversements"
                hideCaption
                bordered={false}
                rows={data.items}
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
                  { key: 'collected', label: 'Encaissé', align: 'right', render: (row) => formatCents(row.collected) },
                  { key: 'fee', label: 'Commission', align: 'right', render: (row) => `− ${formatCents(row.fee)}` },
                  { key: 'net', label: 'Net reversé', align: 'right', render: (row) => formatCents(row.net) },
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
                            void prepare(row.id, '/portal/statement/pdf', { ...periodOf(row.id), remittanceId: row.id }, (id) => `/portal/statement/pdfs/${id}/file`)
                          }
                        />
                        <Bouton variant="link" size="sm" label="CSV" ariaLabel={`CSV : relevé du ${row.date}`} onPress={() => void save(statementOf(row.id))} />
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </section>
        </>
      )}
    </>
  );
}
