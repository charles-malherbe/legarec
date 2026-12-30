import {
  allocatePayment,
  companyName,
  formatDate,
  fullName,
  newPayment,
  parseCents,
  PAYMENT_STATUS_LABELS,
  caseLabel,
  PAYMENT_COLLECTOR_LABELS,
  PAYMENT_METHOD_LABELS,
  paymentCollector,
  paymentMethod,
  type CaseDetail,
  type Payment,
  type PaymentCollector,
  type PaymentMethod,
} from '@legarec/contracts';
import { euros } from './amounts';
import { Badge, Bouton, Carte, Case, Champ, ChampNombre, Onglets, Tableau, useConfirm, usePages, useToast, type Tone } from '@legarec/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';

const TONE: Record<Payment['status'], Tone> = {
  RECEIVED: 'info',
  DEPOSITED: 'warning',
  CASHED: 'success',
  BOUNCED: 'danger',
  RECONCILED: 'success',
  TO_RECONCILE: 'warning',
};
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());

/** « Chèque 4581207 · Banque X », « Carte bancaire · libellé »: only what was typed. */
const meansText = (method: PaymentMethod, parts: string[]) => [PAYMENT_METHOD_LABELS[method], ...parts.filter((part) => part.trim())].join(' · ');

export function PaymentForm({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [method, setMethod] = useState<PaymentMethod>('CHEQUE');
  const [collectedBy, setCollectedBy] = useState<PaymentCollector>('FIRM');
  const [amount, setAmount] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [bank, setBank] = useState('');
  const [receivedOn, setReceivedOn] = useState(today);
  const [depositedOn, setDepositedOn] = useState('');
  // The SIRET of a company, the number of the case for a person or while the SIRET is missing (30/12/2026).
  const [label, setLabel] = useState(() => caseLabel(data.identifier, data.reference));
  const [reconciled, setReconciled] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const value = parseCents(amount) ?? 0;
  const split = allocatePayment(value, { interest: data.interest, principal: data.principal, fees: data.fees });
  const direct = collectedBy === 'CREDITOR';

  const submit = () => {
    const common = { amount: value, receivedOn, label, collectedBy };
    const parsed = newPayment.safeParse(
      method === 'CHEQUE'
        ? { ...common, method, chequeNumber, bank, depositedOn: direct ? null : depositedOn || null }
        : method === 'TRANSFER'
          ? { ...common, method, reconciled: direct || reconciled }
          : { ...common, method },
    );
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
      return;
    }
    setErrors({});
    const body = parsed.data;
    confirm({
      title: 'Enregistrer ce paiement ?',
      body: direct
        ? 'Le créancier a déjà cette somme : elle réduit la dette et compte pour la commission, sans être reversée. Aucune quittance n’est générée.'
        : method === 'CHEQUE'
          ? 'La quittance sera générée à l’encaissement du chèque.'
          : method !== 'TRANSFER'
            ? 'Le paiement est définitif : la quittance est générée immédiatement.'
            : reconciled
              ? 'Le virement est rapproché du dossier : la quittance est générée immédiatement.'
              : 'La quittance sera générée au rapprochement du virement.',
      confirmLabel: 'Enregistrer le paiement',
      details: [
        { k: 'Dossier', v: `${data.isIndividual ? fullName(data.name) : companyName(data.name)} · ${caseLabel(data.identifier, data.reference)}` },
        { k: 'Moyen', v: meansText(method, method === 'CHEQUE' ? [chequeNumber, bank] : [label]) },
        { k: 'Encaissé par', v: PAYMENT_COLLECTOR_LABELS[collectedBy] },
        { k: 'Montant', v: euros(value) },
        { k: 'Imputation prévue', v: `Intérêts ${euros(split.interest)} · principal ${euros(split.principal)}` },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/payments`, { body });
        toast({ message: 'Paiement enregistré.' });
        onClose();
      },
    });
  };
  const labelNeeded = method === 'TRANSFER' && !direct;
  return (
    <Carte title="Enregistrer un paiement" description="Moyen utilisé et lieu d’encaissement" actionLabel="Fermer" onAction={onClose}>
      <div className={layout.stack}>
        <Onglets
          label="Encaissé par"
          items={paymentCollector.options.map((collector) => ({
            label: `Encaissé par ${collector === 'FIRM' ? 'Legarec' : 'le créancier'}`,
            selected: collectedBy === collector,
            pick: () => setCollectedBy(collector),
          }))}
          layout={{ alignSelf: 'flex-start' }}
        />
        <div className={layout.form}>
          <Champ
            label="Moyen de paiement"
            type="select"
            value={method}
            options={paymentMethod.options.map((option) => ({ value: option, label: PAYMENT_METHOD_LABELS[option] }))}
            onChange={(chosen) => setMethod(paymentMethod.parse(chosen))}
          />
          <ChampNombre label="Montant" kind="amount" min={0} suffix="€" required value={amount} error={errors.amount} onChange={setAmount} />
          <Champ
            label={method === 'CHEQUE' ? 'Date de réception' : method === 'TRANSFER' ? 'Date du virement' : 'Date du paiement'}
            type="date"
            required
            value={receivedOn}
            error={errors.receivedOn}
            onChange={setReceivedOn}
          />
          {method === 'CHEQUE' && (
            <>
              <Champ
                label="Numéro du chèque"
                inputMode="numeric"
                required={!direct}
                optional={direct}
                value={chequeNumber}
                error={errors.chequeNumber}
                onChange={setChequeNumber}
              />
              <Champ label="Banque" required={!direct} optional={direct} value={bank} error={errors.bank} onChange={setBank} />
              {!direct && <Champ label="Date de remise" type="date" optional value={depositedOn} error={errors.depositedOn} onChange={setDepositedOn} />}
            </>
          )}
          <Champ label="Libellé reçu" required={labelNeeded} optional={!labelNeeded} value={label} error={errors.label} onChange={setLabel} />
        </div>
        {method === 'TRANSFER' && !direct && (
          <Case label="Rapproché avec ce dossier" description="Le libellé et le montant correspondent." checked={reconciled} onToggle={setReconciled} />
        )}
        {value > 0 && (
          <p className={layout.muted}>
            Imputation : intérêts {euros(split.interest)}, principal {euros(split.principal)}, frais {euros(split.fees)}
            {split.remainder > 0 && `, trop-perçu ${euros(split.remainder)}`}. Le calcul définitif est fait par l’API.
          </p>
        )}
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton label="Enregistrer le paiement" onPress={submit} />
        </div>
      </div>
    </Carte>
  );
}

export function PaymentsCard({ data }: { data: CaseDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const pages = usePages(data.payments, 'paiements', 'Pagination des paiements', data.id);
  const settle = (payment: Payment, status: 'CASHED' | 'BOUNCED' | 'RECONCILED') => {
    const bounced = status === 'BOUNCED';
    confirm({
      tone: bounced ? 'danger' : 'primary',
      title: bounced ? 'Déclarer ce chèque impayé ?' : status === 'CASHED' ? 'Confirmer l’encaissement ?' : 'Rapprocher ce virement ?',
      body: bounced
        ? payment.status === 'CASHED' && payment.collectedBy === 'FIRM'
          ? 'Le chèque déjà encaissé revient impayé : le paiement est annulé, sa quittance ne vaut plus, le montant dû est rétabli et le suivi du dossier reprend. S’il a déjà été reversé au créancier, il est repris sur son prochain reversement.'
          : 'Le paiement est annulé, le montant dû est rétabli et le suivi du dossier reprend.'
        : 'Le paiement devient définitif et la quittance est générée.',
      confirmLabel: bounced ? 'Déclarer impayé' : 'Confirmer',
      reasonLabel: bounced ? 'Motif du rejet' : undefined,
      details: [
        { k: 'Dossier', v: data.isIndividual ? fullName(data.name) : companyName(data.name) },
        { k: 'Montant', v: euros(payment.amount) },
        ...(payment.chequeNumber ? [{ k: 'Chèque', v: payment.chequeNumber, identifiers: [payment.chequeNumber] }] : []),
      ],
      onConfirm: async (reason) => {
        await change(`/cases/${data.id}/payments/${payment.id}`, { method: 'PUT', body: { status, reason, version: payment.version } });
        toast({
          message: bounced ? 'Chèque impayé : paiement annulé, suivi repris.' : 'Paiement définitif, quittance générée.',
          tone: bounced ? 'danger' : 'success',
        });
      },
    });
  };
  return (
    <Carte title="Paiements et quittances" padding="none">
      <Tableau
        caption="Paiements"
        hideCaption
        bordered={false}
        narrowCards="medium"
        rows={pages.shown}
        rowId={(row) => row.id}
        emptyTitle="Aucun paiement enregistré"
        columns={[
          { key: 'date', label: 'Reçu le', value: (row) => formatDate(row.receivedOn) },
          {
            key: 'method',
            label: 'Moyen',
            value: (row) => ({
              text: PAYMENT_METHOD_LABELS[row.method],
              sub: [row.chequeNumber, row.bank, row.label].filter(Boolean).join(' · ') || undefined,
              subIdentifiers: [row.chequeNumber, row.label].filter((part) => part !== null),
            }),
          },
          {
            key: 'collectedBy',
            label: 'Encaissé par',
            value: (row) => (row.collectedBy === 'CREDITOR' ? 'Créancier' : 'Legarec'),
          },
          {
            key: 'amount',
            label: 'Montant',
            align: 'right',
            value: (row) => ({ text: euros(row.amount), strong: true, sub: `dont intérêts ${euros(row.allocation.interest)}` }),
          },
          { key: 'status', label: 'Statut', render: (row) => <Badge label={PAYMENT_STATUS_LABELS[row.status]} tone={TONE[row.status]} /> },
          {
            key: 'actions',
            label: 'Suite',
            render: (row) => (
              <span className={layout.inline}>
                {row.receiptId && (
                  <Link to="/documents" className={layout.link}>
                    Quittance
                  </Link>
                )}
                {data.canAct && row.method === 'CHEQUE' && (row.status === 'RECEIVED' || row.status === 'DEPOSITED') && (
                  <>
                    <Bouton variant="secondary" size="xs" label="Encaissé" onPress={() => settle(row, 'CASHED')} />
                    <Bouton variant="danger-outline" size="xs" label="Impayé" onPress={() => settle(row, 'BOUNCED')} />
                  </>
                )}
                {/* Cashed, and back from the bank unpaid all the same (question 297). */}
                {data.canAct && row.method === 'CHEQUE' && row.status === 'CASHED' && (
                  <Bouton variant="danger-outline" size="xs" label="Impayé" onPress={() => settle(row, 'BOUNCED')} />
                )}
                {data.canAct && row.status === 'TO_RECONCILE' && (
                  <Bouton variant="secondary" size="xs" label="Rapprocher" onPress={() => settle(row, 'RECONCILED')} />
                )}
              </span>
            ),
          },
        ]}
      />
      {pages.bar}
    </Carte>
  );
}
