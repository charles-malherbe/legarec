import { companyName, formatExact, REMITTANCE_STATE_LABELS, type RemittanceRow } from '@legarec/contracts';
import { View } from 'react-native';
import { euros } from '../../lib/cases';
import { counted } from '../../lib/groups';
import { Badge, css, Fact, Row, Txt } from '../../ui/kit';
import { REMITTANCE_TONES } from './treasury';

/** A creditor of a batch, waiting or validated: nothing is typed by hand. */
export function RemittanceRowLine({ row, last, onPress }: { row: RemittanceRow; last: boolean; onPress: () => void }) {
  return (
    <Row last={last} hint="Ouvre le détail" onPress={onPress}>
      <View style={{ gap: 4 }}>
        <View style={[css.wrap, { justifyContent: 'space-between' }]}>
          <Txt kind="strong">{companyName(row.creditor)}</Txt>
          <Badge label={REMITTANCE_STATE_LABELS[row.state]} tone={REMITTANCE_TONES[row.state]} />
        </View>
        <Txt kind="small">{`Encaissé ${euros(row.collected)} · ${counted(row.payments, 'encaissement')}`}</Txt>
        <Txt kind="strong">{`À verser : ${row.state === 'BELOW_MINIMUM' ? 'reporté' : euros(row.toPay)}`}</Txt>
        {!!row.reason && <Txt kind="small">{`Motif : ${row.reason}`}</Txt>}
      </View>
    </Row>
  );
}

export const RemittanceFacts = ({ row }: { row: RemittanceRow }) => (
  <View style={{ gap: 6 }}>
    <Badge label={REMITTANCE_STATE_LABELS[row.state]} tone={REMITTANCE_TONES[row.state]} />
    <Fact label="Encaissé" value={formatExact(row.collected)} />
    <Fact label="Honoraires TTC" value={row.feesGross ? `−\u00a0${formatExact(row.feesGross)} (${formatExact(row.feesNet)} HT)` : '—'} />
    {row.credits > 0 && <Fact label="Avoirs rendus" value={formatExact(row.credits)} />}
    {row.clawbacks > 0 && <Fact label="Reprises" value={`−\u00a0${formatExact(row.clawbacks)}`} />}
    <Fact strong label="À verser" value={row.state === 'BELOW_MINIMUM' ? 'reporté' : formatExact(row.toPay)} />
    <Fact label="Compte" value={row.account ?? '—'} />
    {!!row.invoice && <Fact label="Facture" value={row.invoice} />}
    {!!row.reason && <Fact label="Motif" value={row.reason} />}
  </View>
);
