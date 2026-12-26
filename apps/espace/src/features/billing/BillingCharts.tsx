import { Fragment } from 'react';
import { type BillingStatistics, companyName, monthText } from '@legarec/contracts';
import { Faits, Bouton, Carte, Progression, Tableau, Depliant } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import css from './Billing.module.css';
import { capital, euros, plural } from './billingFigures';

/** Room of « 12/26 » under its bars, and of the amounts beside them. */
const MONTH_REM = 3;
const AMOUNTS_PX = 88;

/** A label written as it is: the one of the library measures each word in the page first. */
const label = (anchor: 'middle' | 'end', drop: string, text: (value: string | number) => string) =>
  function Label({ x, y, payload }: { x: number | string; y: number | string; payload: { value: string | number } }) {
    return (
      <text x={x} y={y} dy={drop} textAnchor={anchor} fill="var(--text-2)" fontSize="var(--fs-xs)">
        {text(payload.value)}
      </text>
    );
  };
const MonthLabel = label('middle', '0.71em', String);
const AmountLabel = label('end', '0.355em', (value) => euros(Math.round(Number(value) * 100)));

/** The charts of the statistics, read apart from the page: their library is heavy. */
export default function BillingCharts({ data, onCreditor }: { data: BillingStatistics; onCreditor: (name: string) => void }) {
  const top = data.creditors.filter((item) => item.invoiced > 0).slice(0, 5);
  // One month out of how many is written. Left to the chart, each label is measured in the page, which is laid out again each
  // time: almost a second on the first opening (26/12/2026).
  const [every, setEvery] = useState(1);
  const fit = (width: number) => {
    const month = (width - AMOUNTS_PX) / Math.max(1, data.months.length);
    if (month > 0) setEvery(Math.ceil((MONTH_REM * parseFloat(getComputedStyle(document.documentElement).fontSize)) / month));
  };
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
                <ResponsiveContainer width="100%" height="100%" onResize={fit}>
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
                    <CartesianGrid vertical={false} verticalCoordinatesGenerator={() => []} stroke="var(--border)" strokeDasharray="5 5" />
                    <XAxis dataKey="label" interval={every - 1} tickLine={false} axisLine={false} tick={MonthLabel} />
                    <YAxis width={80} interval={0} tickLine={false} axisLine={false} tick={AmountLabel} />
                    <Bar dataKey="Facturé" fill="var(--data-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="Encaissé" fill="var(--marine)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <Depliant className={layout.details} title="Voir les données par mois">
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
              </Depliant>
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
              <Depliant className={layout.details} title="Voir tous les créanciers">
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
              </Depliant>
            )}
            <div className={css.periodFacts}>
              <Faits
                items={[
                  ['Avoirs émis', data.creditNotes.count > 0 ? `${data.creditNotes.count} · ${euros(data.creditNotes.net)} HT` : 'Aucun'],
                  [
                    'Délai moyen de paiement',
                    <Fragment key="delai">
                      {data.delay.days === null ? '—' : plural(data.delay.days, 'jour', 'jours')}
                      <span className={layout.hint}>
                        {data.delay.days === null
                          ? ' aucune facture saisie à la main réglée'
                          : ` sur ${plural(data.delay.count, 'facture', 'factures')} saisies à la main`}
                      </span>
                    </Fragment>,
                  ],
                ]}
              />
            </div>
          </div>
        </Carte>
      </aside>
    </div>
  );
}
