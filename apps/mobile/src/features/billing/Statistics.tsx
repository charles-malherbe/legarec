import { companyName, monthText, type BillingStatistics } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { euros } from '../../lib/cases';
import { capital } from '../../lib/days';
import { counted } from '../../lib/groups';
import { Bars, Progress } from '../../ui/charts';
import { Button, Card, css, Fact, Stats, Txt } from '../../ui/kit';
import { invoiceFigures } from './billing';
import { Even } from '../../ui/even';

/** The figures of the invoices, twelve months of them, then what each creditor was billed (BillingCharts.tsx of the web portal). */
export function Statistics({ data, onCreditor }: { data: BillingStatistics; onCreditor: (name: string) => void }) {
  const [all, setAll] = useState(false);
  const billed = data.creditors.filter((item) => item.invoiced > 0);
  const largest = billed[0]?.invoiced ?? 1;
  const months = data.months.filter((item) => item.invoiced !== 0 || item.collected !== 0);
  return (
    <>
      <Stats items={invoiceFigures(data)} />
      <Card title="Facturé et encaissé par mois">
        <Txt kind="small">Montants TTC, avoirs déduits · douze mois</Txt>
        {months.length === 0 ? (
          <Txt color="text-2">Aucune facture sur ces douze mois.</Txt>
        ) : (
          <Bars
            series={[
              { name: 'Facturé', color: 'border-strong' },
              { name: 'Encaissé', color: 'marine' },
            ]}
            rows={months.map((item) => ({
              label: capital(monthText(item.month)),
              values: [item.invoiced, item.collected],
              texts: [euros(item.invoiced), euros(item.collected)],
            }))}
          />
        )}
      </Card>
      <Card title="Par créancier">
        <Txt kind="small">{`Facturé TTC ${data.inLabel}`}</Txt>
        {billed.length === 0 && <Txt color="text-2">{`Aucune facture ${data.inLabel}.`}</Txt>}
        {!all &&
          billed.slice(0, 5).map((item) => (
            <Even key={item.id}>
              <View style={css.between}>
                <Button
                  look="link"
                  label={companyName(item.name)}
                  spoken={`${companyName(item.name)} : afficher ses factures`}
                  style={{ flexShrink: 1 }}
                  onPress={() => onCreditor(item.name)}
                />
                <Txt kind="strong">{euros(item.invoiced)}</Txt>
              </View>
              <Progress value={(item.invoiced / largest) * 100} />
            </Even>
          ))}
        {all &&
          data.creditors.map((item) => (
            <Even key={item.id} style={{ gap: 4 }}>
              <Txt kind="strong">{companyName(item.name)}</Txt>
              <Fact label="Facturé" value={euros(item.invoiced)} />
              <Fact label="Encaissé" value={euros(item.collected)} />
              <Fact label="À encaisser" value={euros(item.due)} />
            </Even>
          ))}
        {data.creditors.length > 0 && (
          <Button look="secondary" label={all ? 'Voir les plus facturés' : 'Voir tous les créanciers'} onPress={() => setAll(!all)} />
        )}
        <Fact label="Avoirs émis" value={data.creditNotes.count > 0 ? `${data.creditNotes.count} · ${euros(data.creditNotes.net)} HT` : 'Aucun'} />
        <Fact label="Délai moyen de paiement" value={data.delay.days === null ? '—' : counted(data.delay.days, 'jour')} />
        <Txt kind="small">
          {data.delay.days === null
            ? 'Aucune facture saisie à la main réglée.'
            : `Sur ${counted(data.delay.count, 'facture')} saisie${data.delay.count > 1 ? 's' : ''} à la main.`}
        </Txt>
      </Card>
    </>
  );
}
