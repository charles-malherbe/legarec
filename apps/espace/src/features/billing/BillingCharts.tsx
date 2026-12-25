import { type BillingStatistics, companyName, monthText } from '@legarec/contracts';
import { Bouton, Carte, Progression, Tableau } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import css from './Billing.module.css';
import { capital, euros, plural } from './billingFigures';

/** The charts of the statistics, read apart from the page: their library is heavy. */
export default function BillingCharts({ data, onCreditor }: { data: BillingStatistics; onCreditor: (name: string) => void }) {
  const top = data.creditors.filter((item) => item.invoiced > 0).slice(0, 5);
  const largest = top[0]?.invoiced ?? 0;
  const empty = data.months.every((item) => item.invoiced === 0 && item.collected === 0);
  return (
    <div className={`${layout.columns} ${layout.even}`}>
      <div className={layout.wide}>
        <Carte fill title="Facturé et encaissé par mois" description="Montants TTC, avoirs déduits · douze mois">
          {empty ? (
            <p className={layout.body}>Aucune facture sur ces douze mois.</p>
          ) : (
            <>
              <div
                role="img"
                className={css.chart}
                aria-label={`Facturé et encaissé par mois : ${data.months
                  .filter((item) => item.invoiced !== 0 || item.collected !== 0)
                  .map((item) => `${monthText(item.month)} ${euros(item.invoiced)} et ${euros(item.collected)}`)
                  .join(', ')}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.months.map((item) => ({
                      label: `${item.month.slice(5, 7)}/${item.month.slice(2, 4)}`,
                      Facturé: item.invoiced / 100,
                      Encaissé: item.collected / 100,
                    }))}
                    accessibilityLayer={false}
                    margin={{ top: 0, right: 8, bottom: 0, left: 0 }}
                  >
                    <Legend
                      verticalAlign="top"
                      align="right"
                      height={36}
                      iconType="circle"
                      iconSize={12}
                      // In the order of the bars, written in the colour of the text: a pale series stays legible.
                      itemSorter={(item) => (item.dataKey === 'Facturé' ? 0 : 1)}
                      formatter={(value: string) => <span className={css.legend}>{value}</span>}
                    />
                    <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="5 5" />
                    <XAxis
                      dataKey="label"
                      interval="preserveStartEnd"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: 'var(--text-2)', fontSize: 'var(--fs-xs)' }}
                    />
                    <YAxis
                      width={80}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: 'var(--text-2)', fontSize: 'var(--fs-xs)' }}
                      tickFormatter={(value: number) => euros(Math.round(value * 100))}
                    />
                    <Bar dataKey="Facturé" fill="var(--data-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="Encaissé" fill="var(--marine)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <details className={layout.details}>
                <summary>Voir les données par mois</summary>
                <Tableau
                  caption="Facturé et encaissé par mois"
                  hideCaption
                  sticky={false}
                  dense
                  columns={[
                    { key: 'month', label: 'Mois', value: (row: BillingStatistics['months'][number]) => capital(monthText(row.month)) },
                    { key: 'invoiced', label: 'Facturé TTC', align: 'right', value: (row) => euros(row.invoiced) },
                    { key: 'collected', label: 'Encaissé TTC', align: 'right', value: (row) => euros(row.collected) },
                  ]}
                  rows={data.months}
                  rowId={(row) => row.month}
                />
              </details>
            </>
          )}
        </Carte>
      </div>
      <aside className={layout.aside} aria-label={`Répartition ${data.inLabel}`}>
        <Carte title="Par créancier" description={`Facturé TTC ${data.inLabel}`}>
          <div className={layout.stack}>
            {top.length === 0 && <p className={layout.body}>Aucune facture {data.inLabel}.</p>}
            {top.map((item) => (
              <div key={item.id} className={layout.tightStack}>
                <span className={layout.between}>
                  <Bouton
                    variant="link"
                    size="sm"
                    label={companyName(item.name)}
                    ariaLabel={`${companyName(item.name)} : afficher ses factures`}
                    onPress={() => onCreditor(item.name)}
                  />
                  <strong className={layout.num}>{euros(item.invoiced)}</strong>
                </span>
                <Progression value={(item.invoiced / largest) * 100} tone="marine" label={`Part de ${companyName(item.name)}, rapportée au plus facturé`} />
              </div>
            ))}
            {data.creditors.length > 0 && (
              <details className={layout.details}>
                <summary>Voir tous les créanciers</summary>
                <Tableau
                  caption={`Facturation par créancier ${data.inLabel}, montants TTC`}
                  hideCaption
                  sticky={false}
                  dense
                  narrowCards
                  columns={[
                    { key: 'name', label: 'Créancier', value: (row: BillingStatistics['creditors'][number]) => companyName(row.name) },
                    { key: 'invoiced', label: 'Facturé', align: 'right', sortValue: (row) => row.invoiced, value: (row) => euros(row.invoiced) },
                    { key: 'collected', label: 'Encaissé', align: 'right', sortValue: (row) => row.collected, value: (row) => euros(row.collected) },
                    { key: 'due', label: 'À encaisser', align: 'right', sortValue: (row) => row.due, value: (row) => euros(row.due) },
                  ]}
                  rows={data.creditors}
                  rowId={(row) => row.id}
                />
              </details>
            )}
            <dl className={`${layout.facts} ${css.periodFacts}`}>
              <div>
                <dt>Avoirs émis</dt>
                <dd>{data.creditNotes.count > 0 ? `${data.creditNotes.count} · ${euros(data.creditNotes.net)} HT` : 'Aucun'}</dd>
              </div>
              <div>
                <dt>Délai moyen de paiement</dt>
                <dd>
                  {data.delay.days === null ? '—' : plural(data.delay.days, 'jour', 'jours')}
                  <span className={layout.hint}>
                    {data.delay.days === null
                      ? ' aucune facture saisie à la main réglée'
                      : ` sur ${plural(data.delay.count, 'facture', 'factures')} saisies à la main`}
                  </span>
                </dd>
              </div>
            </dl>
          </div>
        </Carte>
      </aside>
    </div>
  );
}
