import {
  companyName,
  formatDate,
  formatExact,
  remittanceBatch,
  remittanceBatches,
  statementPdfAsked,
  statementPeriod,
  todayInParis,
  type RemittanceRow,
} from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Payments } from '../../features/accounting/Payments';
import { RemittanceFacts, RemittanceRowLine } from '../../features/accounting/RemittanceLines';
import { dayOfBatch, isMade } from '../../features/accounting/treasury';
import { handOver } from '../../features/billing/handOver';
import { Allowed, Page } from '../../features/Page';
import { useApi, useChange } from '../../lib/data';
import { counted } from '../../lib/groups';
import { usePreparedPdf } from '../../lib/usePreparedPdf';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, Fact, Failure, Loading } from '../../ui/kit';

export default function BatchPage() {
  return (
    <Allowed path="/tresorerie">
      <Batch />
    </Allowed>
  );
}

function Batch() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isRefetching, refetch } = useApi(remittanceBatch, `/remittances/${id}`);
  // Every batch, the latest first: the statement of a batch starts the day after the one before it.
  const all = useApi(remittanceBatches, '/remittances').data?.items ?? [];
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { prepare, pending } = usePreparedPdf();
  const [opened, setOpened] = useState('');
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const open = data.rows.find((row) => row.creditorId === opened);
  const index = all.findIndex((item) => item.id === id);
  const statement = (row: RemittanceRow) => {
    const period = statementPeriod(
      all.map((item) => ({ on: dayOfBatch(item) })),
      index,
    );
    void prepare(
      'Relevé du créancier',
      row.creditorId,
      statementPdfAsked,
      '/remittances/statements',
      { creditorId: row.creditorId, ...period, batchId: id },
      (file) => `/remittances/statements/${file}/file`,
    );
  };
  const creditNote = (row: RemittanceRow) => {
    handOver({
      invoice: row.invoice!,
      reason: `Correction du reversement du ${formatDate(dayOfBatch(data))} (paiements jusqu’au ${formatDate(data.until)})`,
    });
    setOpened('');
    router.push('/facturation/avoir');
  };
  const markPaid = () => {
    const paidOn = todayInParis();
    confirm({
      title: 'Marquer ces reversements comme versés ?',
      body: 'À faire une fois les virements saisis à la banque. Les relevés et les factures partent ensuite aux créanciers.',
      confirmLabel: 'Marquer comme versés',
      details: [
        { k: 'Lot', v: `paiements jusqu’au ${formatDate(data.until)}` },
        { k: 'Total', v: formatExact(data.total) },
        { k: 'Virements', v: String(data.transfers) },
        { k: 'Date des virements', v: formatDate(paidOn) },
      ],
      onConfirm: async () => {
        await change(`/remittances/${id}/paid`, { body: { paidOn, expectedTotal: data.total } });
        toast({ message: `Reversements du lot marqués comme versés le ${formatDate(paidOn)}.` });
      },
    });
  };
  const paid = data.status === 'PAID';
  return (
    <Page director refreshing={isRefetching} onRefresh={() => void refetch()}>
      <Card title={`Lot du ${formatDate(data.validatedAt.slice(0, 10))}`}>
        <Badge label={paid ? `Versé le ${formatDate(data.paidOn ?? '')}` : 'Virements à faire'} tone={paid ? 'success' : 'warning'} />
        <Fact label="Paiements jusqu’au" value={formatDate(data.until)} />
        <Fact label="Validé par" value={data.validatedBy} />
        <Fact strong label={counted(data.transfers, 'virement')} value={formatExact(data.total)} />
        {!paid && <Button icon="check" label="Marquer comme versés" onPress={markPaid} />}
      </Card>
      <Card title="Créanciers">
        <View>
          {data.rows.map((row, position) => (
            <RemittanceRowLine key={row.creditorId} row={row} last={position === data.rows.length - 1} onPress={() => setOpened(row.creditorId)} />
          ))}
        </View>
      </Card>
      {open && (
        <Sheet
          title={companyName(open.creditor)}
          description={`Lot du ${formatDate(data.validatedAt.slice(0, 10))}`}
          onClose={() => setOpened('')}
          foot={
            isMade(open) && (
              <>
                {index >= 0 && (
                  <Button
                    look="secondary"
                    icon="file"
                    label="Relevé en PDF"
                    spoken={`Relevé en PDF : reversement de ${companyName(open.creditor)}`}
                    busy={pending === open.creditorId}
                    onPress={() => statement(open)}
                  />
                )}
                {!!open.invoice && (
                  <Button
                    look="secondary"
                    icon="edit"
                    label="Préparer l’avoir"
                    spoken={`Préparer l’avoir sur ${open.invoice}`}
                    onPress={() => creditNote(open)}
                  />
                )}
              </>
            )
          }
        >
          <RemittanceFacts row={open} />
          {isMade(open) && open.payments > 0 && <Payments path={`/remittances/${id}/lines/${open.creditorId}`} />}
        </Sheet>
      )}
    </Page>
  );
}
