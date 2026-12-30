import {
  formatDate,
  INVOICE_STATE_LABELS,
  invoiceStatesFor,
  isInvoiceClosed,
  PAYMENT_STATUS_LABELS,
  type CaseDetail,
  type InvoiceState,
  type Payment,
} from '@legarec/contracts';
import { View } from 'react-native';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Badge, Button, Card, css, Fact, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { exact, nameOf } from './shared';
import { EvenCards } from '../../ui/even';

type Invoice = CaseDetail['invoices'][number];
/** The tones of the web portal (invoiceStates.ts). */
const INVOICE_TONE: Record<InvoiceState, Tone> = {
  TO_PROCESS: 'warning',
  IN_PROGRESS: 'info',
  PARTIAL: 'info',
  SETTLED: 'success',
  PROMISE: 'violet',
  PLAN: 'success',
  DUPLICATE_REQUEST: 'neutral',
  DISPUTED: 'danger',
  CREDITED: 'neutral',
  WRITTEN_OFF: 'neutral',
};
export function Invoices({ data }: { data: CaseDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const setState = async (invoice: Invoice, state: InvoiceState, undo = true) => {
    try {
      await change(`/cases/${data.id}/invoices/${invoice.id}/state`, { method: 'PUT', body: { state } });
      toast({
        message: `Facture ${invoice.number} : ${INVOICE_STATE_LABELS[state]}.`,
        undo: undo ? () => void setState(invoice, invoice.state, false) : undefined,
      });
    } catch (error) {
      toast({
        tone: 'danger',
        message:
          error instanceof ApiError && error.code === 'PLAN_IN_PROGRESS'
            ? 'Un échéancier est en cours sur ce dossier : annulez-le ou terminez-le avant de changer ce statut.'
            : 'Le statut de la facture n’a pas pu être modifié. Réessayez.',
      });
    }
  };
  /** No longer owed: the amount leaves the debt of the case, so it is confirmed first. */
  const choose = (invoice: Invoice, state: InvoiceState) => {
    if (state === invoice.state) return;
    if (!isInvoiceClosed(state) || isInvoiceClosed(invoice.state)) return void setState(invoice, state);
    confirm({
      tone: 'danger',
      title: state === 'CREDITED' ? `Annuler la facture ${invoice.number} par avoir ?` : `Classer la facture ${invoice.number} irrécouvrable ?`,
      body: 'Son montant restant n’est plus réclamé au débiteur : il sort du reste à payer et des relances. Un autre statut le rétablit.',
      details: [
        { k: 'Débiteur', v: nameOf(data) },
        { k: 'Facture', v: invoice.number },
        { k: 'Principal retiré', v: exact(invoice.amount) },
        { k: 'Nouveau statut', v: INVOICE_STATE_LABELS[state] },
      ],
      confirmLabel: state === 'CREDITED' ? 'Annuler par avoir' : 'Classer irrécouvrable',
      cancelLabel: 'Ne rien changer',
      onConfirm: () => setState(invoice, state),
    });
  };
  return (
    <>
      <EvenCards>
        {data.invoices.map((item) => (
          <Card key={item.id}>
            <View style={css.between}>
              <Txt kind="strong" selectable style={css.grow}>
                {item.number}
              </Txt>
              <Badge label={INVOICE_STATE_LABELS[item.state]} tone={INVOICE_TONE[item.state]} />
            </View>
            <Txt kind="small">
              Émise le {formatDate(item.issued)} · échéance le {formatDate(item.due)}
            </Txt>
            <Fact label="Total à payer" value={exact(item.figures.total)} />
            <Fact label="Payé" value={exact(item.figures.paid)} />
            <Fact strong label="Reste à payer" value={exact(item.figures.left)} />
            {data.canAct && (
              <Select
                label={`Statut de la facture ${item.number}`}
                value={item.state}
                options={invoiceStatesFor({ state: item.state, left: item.amount, paid: item.figures.principal - item.amount }).map((value) => ({
                  value,
                  label: INVOICE_STATE_LABELS[value],
                }))}
                onChange={(state) => choose(item, state)}
              />
            )}
          </Card>
        ))}
      </EvenCards>
    </>
  );
}

const PAYMENT_TONE: Record<Payment['status'], Tone> = {
  RECEIVED: 'info',
  DEPOSITED: 'warning',
  CASHED: 'success',
  BOUNCED: 'danger',
  RECONCILED: 'success',
  TO_RECONCILE: 'warning',
};
type Settled = 'CASHED' | 'BOUNCED' | 'RECONCILED';
/** What may still happen to a payment; a cheque cashed may come back unpaid all the same (question 297). */
const nextOf = ({ method, status }: Payment): Settled[] => {
  if (status === 'TO_RECONCILE') return ['RECONCILED'];
  if (method !== 'CHEQUE') return [];
  return status === 'RECEIVED' || status === 'DEPOSITED' ? ['CASHED', 'BOUNCED'] : status === 'CASHED' ? ['BOUNCED'] : [];
};
const NEXT_LABELS: Record<Settled, string> = { CASHED: 'Encaissé', BOUNCED: 'Impayé', RECONCILED: 'Rapprocher' };
export function Payments({ data }: { data: CaseDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const settle = (payment: Payment, status: Settled) => {
    const bounced = status === 'BOUNCED';
    confirm({
      tone: bounced ? 'danger' : 'primary',
      title: bounced ? 'Déclarer ce chèque impayé ?' : status === 'CASHED' ? 'Confirmer l’encaissement ?' : 'Rapprocher ce virement ?',
      body: bounced
        ? payment.status === 'CASHED'
          ? 'Le chèque déjà encaissé revient impayé : le paiement est annulé, sa quittance ne vaut plus, le montant dû est rétabli et le suivi du dossier reprend. S’il a déjà été reversé au créancier, il est repris sur son prochain reversement.'
          : 'Le paiement est annulé, le montant dû est rétabli et le suivi du dossier reprend.'
        : 'Le paiement devient définitif et la quittance est générée.',
      confirmLabel: bounced ? 'Déclarer impayé' : 'Confirmer',
      reasonLabel: bounced ? 'Motif du rejet' : undefined,
      details: [
        { k: 'Dossier', v: nameOf(data) },
        { k: 'Montant', v: exact(payment.amount) },
        ...(payment.chequeNumber ? [{ k: 'Chèque', v: payment.chequeNumber }] : []),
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
  if (!data.payments.length)
    return (
      <Card title="Paiements">
        <Txt color="text-2">Aucun paiement reçu.</Txt>
      </Card>
    );
  return (
    <>
      <Txt kind="heading">Paiements</Txt>
      <EvenCards>
        {data.payments.map((item) => (
          <Card key={item.id}>
            <View style={css.between}>
              <Txt kind="strong">{exact(item.amount)}</Txt>
              <Badge label={PAYMENT_STATUS_LABELS[item.status]} tone={PAYMENT_TONE[item.status]} />
            </View>
            <Txt kind="small">
              {item.method === 'CHEQUE' ? `Chèque ${item.chequeNumber ?? ''} · ${item.bank ?? ''}` : `Virement · ${item.label ?? ''}`} · reçu le{' '}
              {formatDate(item.receivedOn)}
            </Txt>
            {data.canAct && nextOf(item).length > 0 && (
              <View style={css.wrap}>
                {nextOf(item).map((status) => (
                  <Button
                    key={status}
                    look={status === 'BOUNCED' ? 'danger' : 'secondary'}
                    label={NEXT_LABELS[status]}
                    style={css.grow}
                    onPress={() => settle(item, status)}
                  />
                ))}
              </View>
            )}
          </Card>
        ))}
      </EvenCards>
    </>
  );
}
