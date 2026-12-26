import {
  companyName,
  formatDate,
  formatExact,
  REMITTANCE_STATE_LABELS,
  remittanceClawbacks,
  type RemittanceClawback,
  type remittanceDraft,
  type RemittanceRow,
} from '@legarec/contracts';
import { router } from 'expo-router';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { View } from 'react-native';
import { z } from 'zod';
import { euros } from '../../lib/cases';
import { useApi, useChange } from '../../lib/data';
import { counted } from '../../lib/groups';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, Chips, css, Empty, Fact, Notice, Problem, Row, Txt } from '../../ui/kit';
import { handOver } from '../billing/handOver';
import { Shortened } from '../Shortened';
import { Payments } from './Payments';
import { RemittanceFacts, RemittanceRowLine } from './RemittanceLines';
import { batchTotals, type Batch, type Retained } from './treasury';
import { Even } from '../../ui/even';

type Step = 'draft' | 'todo' | 'paid';
const STEPS = [
  ['Préparation', 'Calculée par l’application sur les paiements définitifs'],
  ['Validation', 'Directeur, ou Responsable par délégation'],
  ['Virements', 'Saisis à la banque, puis marqués versés'],
  ['Relevés', 'Envoyés aux créanciers avec la facture'],
] as const;

/** « Reversements »: the Director validates, or the manager acting for them. `retained` is held by the page. */
export function Remittances(props: {
  draft: z.infer<typeof remittanceDraft>;
  rows: RemittanceRow[];
  batches: Batch[];
  retained: Retained;
  setRetained: Dispatch<SetStateAction<Retained>>;
}) {
  const { draft, rows, batches, retained, setRetained } = props;
  const [step, setStep] = useState<Step>('draft');
  const { ready } = batchTotals(rows);
  const todo = batches.filter((item) => item.status === 'VALIDATED');
  const paid = batches.filter((item) => item.status === 'PAID');
  const listed = step === 'todo' ? todo : paid;
  return (
    <>
      <View style={{ marginHorizontal: -16 }}>
        <Chips<Step>
          label="Étapes des reversements"
          value={step}
          choices={[
            { value: 'draft', label: 'À valider', count: ready.length },
            { value: 'todo', label: 'Virements à faire', count: todo.length },
            { value: 'paid', label: 'Versés', count: paid.length },
          ]}
          onChange={setStep}
        />
      </View>
      {step === 'draft' ? (
        <>
          <ToValidate draft={draft} rows={rows} retained={retained} setRetained={setRetained} onValidated={() => setStep('todo')} />
          <Clawbacks />
        </>
      ) : (
        <Card title={step === 'todo' ? 'Virements à faire' : 'Reversements versés'}>
          {listed.length === 0 && <Empty title={step === 'todo' ? 'Aucun virement à faire' : 'Aucun reversement versé'} />}
          <Shortened
            items={listed}
            row={(batch, last) => (
              <Row key={batch.id} last={last} hint="Ouvre le lot" onPress={() => router.push({ pathname: '/tresorerie/[id]', params: { id: batch.id } })}>
                <View style={[css.wrap, { justifyContent: 'space-between' }]}>
                  <Txt kind="strong">{`Lot du ${formatDate(batch.validatedAt.slice(0, 10))}`}</Txt>
                  <Badge label={batch.paidOn ? `Versé le ${formatDate(batch.paidOn)}` : 'Virements à faire'} tone={batch.paidOn ? 'success' : 'warning'} />
                </View>
                <Txt kind="small">{`${counted(batch.transfers, 'virement')} · ${euros(batch.total)}`}</Txt>
              </Row>
            )}
          />
        </Card>
      )}
      <Card title="Déroulement d’un lot">
        {STEPS.map(([title, text], index) => (
          <View key={title} accessible>
            <Txt kind="strong">{`${index + 1}. ${title}`}</Txt>
            <Txt kind="small">{text}</Txt>
          </View>
        ))}
      </Card>
    </>
  );
}

function ToValidate(props: {
  draft: z.infer<typeof remittanceDraft>;
  rows: RemittanceRow[];
  retained: Retained;
  setRetained: Dispatch<SetStateAction<Retained>>;
  onValidated: () => void;
}) {
  const { draft, rows, retained, setRetained, onValidated } = props;
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [opened, setOpened] = useState('');
  const { ready, blocked, collected, fees, clawbacks, toPay, deferred } = batchTotals(rows);
  const open = rows.find((row) => row.creditorId === opened);
  const release = (id: string) => setRetained((list) => list.filter((item) => item.creditorId !== id));
  const retain = (row: RemittanceRow) =>
    confirm({
      tone: 'danger',
      title: `Retenir ${companyName(row.creditor)} de ce lot ?`,
      body: 'Ses encaissements passent dans le lot suivant. Le motif est noté au journal d’audit.',
      confirmLabel: 'Retenir le créancier',
      reasonLabel: 'Motif de la retenue',
      reasonPlaceholder: 'Ex. : litige sur le mandat, compte à vérifier…',
      details: [
        { k: 'Créancier', v: companyName(row.creditor) },
        { k: 'Montant', v: formatExact(row.toPay) },
        { k: 'Lot suivant', v: 'ses encaissements y passent' },
      ],
      onConfirm: (reason) => {
        setRetained((list) => [...list, { creditorId: row.creditorId, reason }]);
        setOpened('');
        toast({ message: `${companyName(row.creditor)} retenu de ce lot.`, undo: () => release(row.creditorId) });
      },
    });
  const validate = () =>
    confirm({
      title: 'Valider le lot de reversements ?',
      body: 'Une facture de commission est émise pour chaque créancier versé. Les virements restent à saisir à la banque.',
      confirmLabel: 'Valider le lot',
      details: [
        { k: 'Période', v: `paiements définitifs jusqu’au ${formatDate(draft.until)}` },
        { k: 'Créanciers versés', v: String(ready.length) },
        { k: 'Encaissé', v: formatExact(collected) },
        { k: 'Honoraires TTC', v: formatExact(fees) },
        ...(clawbacks ? [{ k: 'Reprises', v: formatExact(clawbacks) }] : []),
        { k: 'À verser', v: formatExact(toPay) },
        ...(retained.length ? [{ k: 'Retenus', v: String(retained.length) }] : []),
      ],
      onConfirm: async () => {
        await change('/remittances', {
          schema: z.object({ id: z.string() }),
          body: { until: draft.until, expected: ready.map((row) => ({ creditorId: row.creditorId, toPay: row.toPay, accountId: row.accountId })), retained },
        });
        setRetained([]);
        onValidated();
        toast({ message: `Lot validé : ${counted(ready.length, 'virement')} à faire, ${formatExact(toPay)}.` });
      },
    });
  return (
    <>
      {blocked.map((row) => (
        <View key={row.creditorId}>
          <Notice
            tone="warning"
            title={`${companyName(row.creditor)} : ${REMITTANCE_STATE_LABELS[row.state].toLowerCase()}`}
            text={
              row.state === 'NO_ACCOUNT'
                ? 'Aucun compte de reversement confirmé par téléphone : ses encaissements attendent le lot suivant.'
                : 'Un dossier encaissé n’a pas de mandat : sa commission ne peut pas être calculée.'
            }
          />
          <Button
            look="link"
            label="Voir le créancier"
            spoken={`Voir le créancier ${companyName(row.creditor)}`}
            onPress={() => router.push({ pathname: '/creanciers/[id]', params: { id: row.creditorId } })}
          />
        </View>
      ))}
      <Card title="Lot à valider" action={ready.length > 0 && <Badge label="À valider" tone="warning" />}>
        <Txt kind="small">{`Paiements définitifs jusqu’au ${formatDate(draft.until)}, calculé par l’application, non modifiable à la main.`}</Txt>
        {rows.length === 0 && <Empty title="Rien à reverser" text="Aucun chèque encaissé ni virement rapproché depuis le dernier lot." />}
        <View>
          {rows.map((row, index) => (
            <RemittanceRowLine key={row.creditorId} row={row} last={index === rows.length - 1} onPress={() => setOpened(row.creditorId)} />
          ))}
        </View>
        <Fact strong label={counted(ready.length, 'virement')} value={`${formatExact(toPay)} à verser`} />
        <Txt kind="small">
          {[
            ready.length > 0 && `Encaissé ${formatExact(collected)}, honoraires ${formatExact(fees)} TTC.`,
            deferred.count > 0 && `${formatExact(deferred.amount)} reportés : ${counted(deferred.count, 'créancier')} sous le seuil.`,
            'Seuls comptent les chèques encaissés et les virements rapprochés. Honoraires retenus TVA comprise ; frais refacturés jamais déduits.',
          ]
            .filter(Boolean)
            .join(' ')}
        </Txt>
        {ready.length > 0 && <Button label="Valider le lot" onPress={validate} />}
      </Card>
      {open && (
        <Sheet
          title={companyName(open.creditor)}
          description="Lot à valider"
          onClose={() => setOpened('')}
          foot={
            open.state === 'READY' ? (
              <Button look="danger" label="Retenir" spoken={`Retenir ${companyName(open.creditor)} de ce lot`} onPress={() => retain(open)} />
            ) : open.state === 'RETAINED' ? (
              <Button look="secondary" label="Remettre dans le lot" onPress={() => release(open.creditorId)} />
            ) : undefined
          }
        >
          <RemittanceFacts row={open} />
          {open.payments > 0 && <Payments path={`/remittances/draft/${open.creditorId}/lines`} />}
        </Sheet>
      )}
    </>
  );
}

/** « Reprises »: each cheque unpaid after a remittance gave it, taken back from the next one of its creditor. */
function Clawbacks() {
  const { data, error, refetch } = useApi(remittanceClawbacks, '/remittances/clawbacks');
  if (error)
    return (
      <Card title="Reprises">
        <Problem text="La liste des chèques impayés après reversement n’a pas pu être lue." />
        <Button look="secondary" label="Réessayer" onPress={() => void refetch()} />
      </Card>
    );
  const items = data?.items ?? [];
  if (!items.length) return null;
  const waiting = items.filter((item) => item.takenOn === null).length;
  // The credit note of the commission on this cheque, opened in Facturation; nothing is written yet.
  const prepare = (item: RemittanceClawback) => {
    handOver({
      invoice: item.invoice!,
      reason: `Chèque impayé${item.cheque ? ` n° ${item.cheque}` : ''} du dossier ${item.reference}, reversé le ${formatDate(item.remittedOn)}`,
      commission: item.feeNet,
    });
    router.push('/facturation/avoir');
  };
  return (
    <Card title="Reprises" action={waiting > 0 && <Badge label={`${waiting} à reprendre`} tone="warning" />}>
      <Txt kind="small">Chèques impayés après reversement : repris sur le prochain reversement du créancier. Leur commission se corrige par un avoir.</Txt>
      {items.map((item) => (
        <Even key={item.id} style={{ gap: 4 }}>
          <View style={[css.wrap, { justifyContent: 'space-between' }]}>
            <Txt kind="strong">{companyName(item.creditor)}</Txt>
            <Badge label={item.takenOn ? `Repris le ${formatDate(item.takenOn)}` : 'À reprendre'} tone={item.takenOn ? 'neutral' : 'warning'} />
          </View>
          <Txt kind="small">{[item.reference, item.cheque && `Chèque ${item.cheque}`].filter(Boolean).join(' · ')}</Txt>
          <Txt kind="small">{`Reversé le ${formatDate(item.remittedOn)}, impayé le ${formatDate(item.bouncedOn)}`}</Txt>
          <Fact strong label="Repris" value={`−\u00a0${formatExact(item.amount)}`} />
          <Fact label={`Commission facturée · ${item.invoice ?? '—'}`} value={`${formatExact(item.feeNet + item.feeVat)} (${formatExact(item.feeNet)} HT)`} />
          {item.invoice && item.feeNet > 0 && (
            <Button
              look="secondary"
              label="Préparer l’avoir"
              spoken={`Préparer l’avoir sur ${item.invoice} : chèque impayé du dossier ${item.reference}`}
              onPress={() => prepare(item)}
            />
          )}
        </Even>
      ))}
    </Card>
  );
}
