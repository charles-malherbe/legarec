import { companyName, formatDate } from '@legarec/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useChange } from '../../lib/data';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, css, Fact, Txt } from '../../ui/kit';
import { Line } from '../Line';
import { draftOf, money, type BillingRow } from './billing';

export function BillingLine({ row, onPress }: { row: BillingRow; onPress: () => void }) {
  return (
    <Line
      label={`${row.number}, ${companyName(row.client)}, ${row.subject}, ${row.amount}, ${formatDate(row.date)}, ${row.status}`}
      hint={row.draft || row.creditDraft ? 'Reprendre ou supprimer' : 'Ouvre le document'}
      onPress={onPress}
    >
      <View style={[css.wrap, { justifyContent: 'space-between' }]}>
        <Txt kind="strong">{row.number}</Txt>
        <Badge label={row.status} tone={row.tone} />
      </View>
      <Txt>{companyName(row.client)}</Txt>
      {!!row.idLine && <Txt kind="small">{row.idLine}</Txt>}
      <Txt kind="small" color="text-2">
        {row.subject}
      </Txt>
      <View style={[css.wrap, { justifyContent: 'space-between' }]}>
        <Txt kind="small">{formatDate(row.date)}</Txt>
        <Txt kind="strong">{row.kind === 'CONTRACT' || row.amount === '—' ? row.amount : `${row.amount} TTC`}</Txt>
      </View>
    </Line>
  );
}

/** A draft has no number: taken up again where it was left, or deleted. */
export function DraftSheet({ row, onClose }: { row: BillingRow; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { draft, creditDraft } = row;
  const kind = draft ? draftOf(draft.type ?? 'INVOICE') : 'd’avoir';
  const resume = () => {
    onClose();
    router.push(
      draft
        ? { pathname: '/facturation/nouveau', params: { type: draft.type ?? 'INVOICE', brouillon: draft.id } }
        : { pathname: '/facturation/avoir', params: { brouillon: row.id } },
    );
  };
  const remove = () =>
    confirm({
      tone: 'danger',
      title: `Supprimer ce brouillon ${kind} ?`,
      body: 'Le brouillon n’a pas de numéro : rien n’est émis ni envoyé.',
      confirmLabel: 'Supprimer le brouillon',
      details: [
        ...(creditDraft ? [{ k: 'Facture', v: creditDraft.invoice }] : []),
        { k: 'Client', v: companyName(row.client) },
        ...(draft && draft.amount !== null ? [{ k: 'Montant TTC', v: money(draft.amount) }] : []),
      ],
      onConfirm: async () => {
        await change(`${creditDraft ? '/credit-notes' : '/billing'}/drafts/${row.id}`, { method: 'DELETE' });
        toast({ message: 'Brouillon supprimé.' });
        onClose();
      },
    });
  return (
    <Sheet
      title={`Brouillon ${kind}`}
      description={companyName(row.client)}
      onClose={onClose}
      foot={
        <>
          <Button icon="edit" label="Reprendre" onPress={resume} />
          <Button look="danger" icon="trash" label="Supprimer" onPress={remove} />
        </>
      }
    >
      <Fact label="Objet" value={row.subject} />
      <Fact label="Enregistré le" value={formatDate(row.date)} />
      {draft && draft.amount !== null && <Fact label="Montant TTC" value={money(draft.amount)} />}
    </Sheet>
  );
}
