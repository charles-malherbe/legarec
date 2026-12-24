import { formatDate, formatExact, REMITTANCE_METHOD_LABELS, remittanceLines } from '@legarec/contracts';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { counted } from '../../lib/groups';
import { Empty, Fact, Failure, Loading, Txt } from '../../ui/kit';
import { Shortened } from '../Shortened';
import { debtorOf, lineTotals } from './treasury';

/** « Détail des encaissements »: each payment behind a row, and the opening fee of a case, taken once. */
export function Payments({ path }: { path: string }) {
  const { data, error, refetch } = useApi(remittanceLines, path);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const { count, amount } = lineTotals(data.lines);
  return (
    <View style={{ gap: 12 }}>
      <Txt kind="heading">Encaissements</Txt>
      {data.lines.length === 0 ? (
        <Empty title="Aucun encaissement" text="Rien n’est plus à reverser à ce créancier pour ce lot." />
      ) : (
        <>
          <Txt kind="small">{`${counted(count, 'encaissement')} · ${formatExact(amount)}`}</Txt>
          <Shortened
            items={data.lines}
            row={(line) => {
              const fee = line.kind === 'OPENING_FEE';
              return (
                <View key={`${line.kind}-${line.reference}-${line.on}-${line.amount}`} style={{ paddingVertical: 8, gap: 4 }}>
                  <Txt kind="strong">{debtorOf(line.debtor)}</Txt>
                  <Txt kind="small">{[line.reference, line.externalReference, line.on && `reçu le ${formatDate(line.on)}`].filter(Boolean).join(' · ')}</Txt>
                  <Fact
                    label={fee ? 'Frais d’ouverture' : `Encaissement${line.method ? ` · ${REMITTANCE_METHOD_LABELS[line.method]}` : ''}`}
                    value={fee ? '—' : formatExact(line.amount)}
                  />
                  {/* In the batch to validate, the tax is that of the invoice, computed at the validation. */}
                  <Fact
                    label={line.feeVat === null ? 'Honoraires HT' : 'Honoraires TTC'}
                    value={line.feeVat === null ? formatExact(line.feeNet) : `${formatExact(line.feeNet + line.feeVat)} (${formatExact(line.feeNet)} HT)`}
                  />
                </View>
              );
            }}
          />
        </>
      )}
    </View>
  );
}
