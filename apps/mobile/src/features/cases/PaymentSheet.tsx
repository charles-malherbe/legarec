import {
  allocatePayment,
  caseLabel,
  newPayment,
  PAYMENT_COLLECTOR_LABELS,
  PAYMENT_METHOD_LABELS,
  paymentCollector,
  paymentMethod,
  type PaymentCollector,
  type PaymentMethod,
  parseCents,
  todayInParis,
} from '@legarec/contracts';
import { useState } from 'react';
import { useChange } from '../../lib/data';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { DateField, Select, Toggle } from '../../ui/forms';
import { Button, Field, Txt } from '../../ui/kit';
import { caseOf, exact, issuesOf, type SheetProps } from './shared';

const METHODS = paymentMethod.options.map((value) => ({ value, label: PAYMENT_METHOD_LABELS[value] }));
const COLLECTORS = paymentCollector.options.map((value) => ({ value, label: PAYMENT_COLLECTOR_LABELS[value] }));

export function PaymentSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [method, setMethod] = useState<PaymentMethod>('CHEQUE');
  const [collectedBy, setCollectedBy] = useState<PaymentCollector>('FIRM');
  const [amount, setAmount] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [bank, setBank] = useState('');
  const [receivedOn, setReceivedOn] = useState(todayInParis);
  const [depositedOn, setDepositedOn] = useState('');
  const [label, setLabel] = useState(() => caseLabel(data.identifier, data.reference));
  const [reconciled, setReconciled] = useState(true);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const cheque = method === 'CHEQUE';
  const direct = collectedBy === 'CREDITOR';
  const value = parseCents(amount) ?? 0;
  const split = allocatePayment(value, { interest: data.interest, principal: data.principal, fees: data.fees });

  const submit = () => {
    const common = { amount: value, receivedOn, label, collectedBy };
    const parsed = newPayment.safeParse(
      cheque
        ? { ...common, method, chequeNumber, bank, depositedOn: direct ? null : depositedOn || null }
        : method === 'TRANSFER'
          ? { ...common, method, reconciled: direct || reconciled }
          : { ...common, method },
    );
    if (!parsed.success) return setErrors(issuesOf(parsed.error));
    setErrors({});
    confirm({
      title: 'Enregistrer ce paiement ?',
      body: direct
        ? 'Le créancier a déjà cette somme : elle réduit la dette et compte pour la commission, sans être reversée. Aucune quittance n’est générée.'
        : cheque
          ? 'La quittance sera générée à l’encaissement du chèque.'
          : method !== 'TRANSFER'
            ? 'Le paiement est définitif : la quittance est générée immédiatement.'
            : reconciled
              ? 'Le virement est rapproché du dossier : la quittance est générée immédiatement.'
              : 'La quittance sera générée au rapprochement du virement.',
      confirmLabel: 'Enregistrer le paiement',
      details: [
        { k: 'Dossier', v: caseOf(data) },
        { k: 'Moyen', v: [PAYMENT_METHOD_LABELS[method], ...(cheque ? [chequeNumber, bank] : [label])].filter(Boolean).join(' · ') },
        { k: 'Encaissé par', v: PAYMENT_COLLECTOR_LABELS[collectedBy] },
        { k: 'Montant', v: exact(value) },
        { k: 'Imputation prévue', v: `Intérêts ${exact(split.interest)} · principal ${exact(split.principal)}` },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/payments`, { body: parsed.data });
        toast({ message: 'Paiement enregistré.' });
        onClose();
      },
    });
  };
  return (
    <Sheet
      title="Enregistrer un paiement"
      description="Moyen utilisé et lieu d’encaissement"
      onClose={onClose}
      foot={<Button label="Enregistrer le paiement" onPress={submit} />}
    >
      <Select label="Encaissé par" value={collectedBy} options={COLLECTORS} onChange={setCollectedBy} />
      <Select label="Moyen de paiement" value={method} options={METHODS} onChange={setMethod} />
      <Field label="Montant (€)" keyboardType="decimal-pad" value={amount} error={errors.amount} onChangeText={setAmount} />
      {cheque ? (
        <>
          <Field
            label={direct ? 'Numéro du chèque (facultatif)' : 'Numéro du chèque'}
            keyboardType="number-pad"
            maxLength={7}
            value={chequeNumber}
            error={errors.chequeNumber}
            onChangeText={setChequeNumber}
          />
          <Field label={direct ? 'Banque (facultatif)' : 'Banque'} value={bank} error={errors.bank} onChangeText={setBank} />
          <DateField label="Date de réception" value={receivedOn} error={errors.receivedOn} onChange={setReceivedOn} />
          {!direct && <DateField label="Date de remise (facultatif)" value={depositedOn} error={errors.depositedOn} onChange={setDepositedOn} />}
        </>
      ) : (
        <DateField
          label={method === 'TRANSFER' ? 'Date du virement' : 'Date du paiement'}
          value={receivedOn}
          error={errors.receivedOn}
          onChange={setReceivedOn}
        />
      )}
      <Field
        label={method === 'TRANSFER' && !direct ? 'Libellé reçu' : 'Libellé reçu (facultatif)'}
        value={label}
        error={errors.label}
        onChangeText={setLabel}
      />
      {method === 'TRANSFER' && !direct && (
        <Toggle label="Rapproché avec ce dossier" description="Le libellé et le montant correspondent." value={reconciled} onChange={setReconciled} />
      )}
      {value > 0 && (
        <Txt kind="small">
          Imputation : intérêts {exact(split.interest)}, principal {exact(split.principal)}, frais {exact(split.fees)}
          {split.remainder > 0 && `, trop-perçu ${exact(split.remainder)}`}. Le calcul définitif est fait par le serveur.
        </Txt>
      )}
    </Sheet>
  );
}
