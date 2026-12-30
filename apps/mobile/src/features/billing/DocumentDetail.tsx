import { companyName, formatDate, todayInParis, type CreditNoteRow } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { useChange } from '../../lib/data';
import { RefusedError } from '../../lib/refusals';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { DateField, Select } from '../../ui/forms';
import { Badge, Button, Card, Fact, Txt } from '../../ui/kit';
import {
  answerDayProblem,
  ANSWERS,
  answersTo,
  billingRefusal,
  creditNoteStatus,
  money,
  sequelOf,
  settlementProblem,
  type Answer,
  type BillingDocument,
  type Kind,
} from './billing';
import { TYPES } from './templates';
import { useBillingPdf } from './useBillingPdf';

const send = (id: string, kind: Kind) => router.push({ pathname: '/e-mails/nouveau', params: { document: id, genre: kind } });

/** An invoice, a quote or a contract that was issued: what it says, then what may be done with it. */
export function DocumentDetail({ row }: { row: BillingDocument }) {
  const pdf = useBillingPdf(row.id, `${{ INVOICE: 'Facture', QUOTE: 'Devis', CONTRACT: 'Contrat' }[row.type]} ${row.number}`);
  const [settling, setSettling] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const invoice = row.type === 'INVOICE';
  return (
    <>
      <Card title={`${TYPES[row.type].label} ${row.number}`}>
        <Badge label={row.status} tone={row.tone} />
        <Fact strong label="Client" value={companyName(row.client)} />
        {!!row.idLine && <Fact label="Identifiant" value={row.idLine} />}
        <Fact label="Objet" value={row.subject} />
        <Fact label="Date" value={formatDate(row.date)} />
        <Fact strong label={row.type === 'CONTRACT' ? 'Durée' : 'Montant TTC'} value={row.amount === null ? (row.duration ?? '—') : money(row.amount)} />
        {!!row.dueOn && <Fact label="Échéance" value={formatDate(row.dueOn)} />}
        {!!row.settledOn && <Fact label="Réglée le" value={formatDate(row.settledOn)} />}
        {invoice && row.left !== undefined && row.left > 0 && !row.settledOn && <Fact label="Reste dû" value={money(row.left)} />}
        {!!row.validUntil && <Fact label="Valable jusqu’au" value={formatDate(row.validUntil)} />}
      </Card>
      <Card title="Actions">
        {answersTo(row).map((item) => (
          <Button key={item} look="secondary" icon="check" label={ANSWERS[item].label} onPress={() => setAnswer(item)} />
        ))}
        {row.settleable && <Button look="secondary" icon="check" label="Marquer réglée" onPress={() => setSettling(true)} />}
        <Button look="secondary" icon="file" label="PDF" spoken={`PDF ${row.number}`} busy={pdf.busy} onPress={pdf.open} />
        {row.toProspect ? (
          <Txt kind="small">Devis à un prospect : aucun contact à qui l’envoyer, son PDF seulement.</Txt>
        ) : (
          <Button look="secondary" icon="send" label="Envoyer" spoken={`Envoyer ${row.number} au créancier`} onPress={() => send(row.id, row.type)} />
        )}
        <Button
          look="secondary"
          icon="plus"
          label="Dupliquer"
          spoken={`Dupliquer ${row.number}`}
          onPress={() => router.push({ pathname: '/facturation/nouveau', params: { type: row.type, copie: row.id } })}
        />
        {invoice && row.status !== 'Annulée par avoir' && (
          <Button
            look="secondary"
            icon="edit"
            label="Avoir"
            spoken={`Avoir sur ${row.number}`}
            onPress={() => router.push({ pathname: '/facturation/avoir', params: { facture: row.number } })}
          />
        )}
      </Card>
      {settling && <SettlementSheet row={row} onClose={() => setSettling(false)} />}
      {answer && <DecisionSheet row={row} answer={answer} onClose={() => setAnswer(null)} />}
    </>
  );
}

export function CreditNoteDetail({ item }: { item: CreditNoteRow }) {
  const pdf = useBillingPdf(item.id, `Avoir ${item.number}`);
  const { status, tone } = creditNoteStatus(item);
  return (
    <>
      <Card title={`Avoir ${item.number}`}>
        <Badge label={status} tone={tone} />
        <Fact strong label="Client" value={companyName(item.client.name, item.client.legalName)} />
        <Fact label="Facture corrigée" value={`${item.invoice} du ${formatDate(item.invoiceIssuedOn)}`} />
        <Fact label="Statut de la facture" value={item.invoiceStatus === 'CANCELLED' ? 'Annulée par avoir' : 'Avoir partiel'} />
        <Fact label="Date" value={formatDate(item.issuedOn)} />
        <Fact label="Motif" value={item.reason} />
        <Fact label="Total HT" value={money(item.net)} />
        <Fact label="TVA 20 %" value={money(item.vat)} />
        <Fact strong label="Total TTC" value={money(item.gross)} />
        <Fact label="Suite" value={item.remittedOn ? status : sequelOf(item.followUp, null)} />
      </Card>
      <Card title="Actions">
        <Button look="secondary" icon="file" label="PDF" spoken={`PDF ${item.number}`} busy={pdf.busy} onPress={pdf.open} />
        <Button look="secondary" icon="send" label="Envoyer" spoken={`Envoyer ${item.number} au créancier`} onPress={() => send(item.id, 'CREDIT_NOTE')} />
      </Card>
    </>
  );
}

/** « Marquer réglée » an invoice typed by hand: the day and the way, noted once, for what is still due. */
function SettlementSheet({ row, onClose }: { row: BillingDocument; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const today = todayInParis();
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<'CHEQUE' | 'TRANSFER'>('TRANSFER');
  const left = row.left ?? 0;
  const wrong = settlementProblem(row.date, paidOn, today);
  const settle = () =>
    confirm({
      title: `Marquer la facture ${row.number} réglée ?`,
      body: 'Le règlement est noté une seule fois et ne se modifie plus. Le statut de la facture passe à « Réglée ».',
      confirmLabel: 'Marquer réglée',
      details: [
        { k: 'Client', v: companyName(row.client) },
        { k: 'Montant réglé', v: money(left) },
        { k: 'Réglée le', v: formatDate(paidOn) },
        { k: 'Mode', v: method === 'CHEQUE' ? 'Chèque' : 'Virement' },
      ],
      onConfirm: async () => {
        try {
          await change(`/billing/${row.id}/settlement`, { body: { paidOn, method, expectedLeft: left } });
        } catch (error) {
          const refusal = billingRefusal(error);
          if (!refusal) throw error;
          throw new RefusedError(refusal);
        }
        onClose();
        toast({ message: `Facture ${row.number} marquée réglée.` });
      },
    });
  return (
    <Sheet
      title={`Marquer réglée : ${row.number}`}
      description={`${companyName(row.client)} · reste dû ${money(left)} · chèque ou virement, noté à la main`}
      onClose={onClose}
      foot={<Button label="Marquer réglée" disabled={!paidOn || !!wrong} onPress={settle} />}
    >
      <DateField label="Réglée le" value={paidOn} error={wrong} onChange={setPaidOn} />
      <Select<'CHEQUE' | 'TRANSFER'>
        label="Mode de règlement"
        value={method}
        options={[
          { value: 'TRANSFER', label: 'Virement' },
          { value: 'CHEQUE', label: 'Chèque' },
        ]}
        onChange={setMethod}
      />
    </Sheet>
  );
}

/** The answer of the client, noted by hand once: a quote accepted within its validity, or refused; a contract signed. */
function DecisionSheet({ row, answer, onClose }: { row: BillingDocument; answer: Answer; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const today = todayInParis();
  const [day, setDay] = useState(today);
  const { label, day: dayLabel, status } = ANSWERS[answer];
  const wrong = answerDayProblem(row, answer, day, today);
  const decide = () =>
    confirm({
      title: `${label} ${row.type === 'CONTRACT' ? 'le contrat' : 'le devis'} ${row.number} ?`,
      body: `La réponse est notée une seule fois et ne se modifie plus. Le statut passe à « ${status} ».`,
      confirmLabel: label,
      details: [
        { k: 'Client', v: companyName(row.client) },
        { k: 'Objet', v: row.subject },
        ...(row.amount === null ? [] : [{ k: 'Montant TTC', v: money(row.amount) }]),
        { k: dayLabel, v: formatDate(day) },
      ],
      onConfirm: async () => {
        try {
          await change(`/billing/${row.id}/decision`, { body: { decision: answer, decidedOn: day } });
        } catch (error) {
          const refusal = billingRefusal(error, row.type);
          if (!refusal) throw error;
          throw new RefusedError(refusal);
        }
        onClose();
        toast({ message: `${TYPES[row.type].label} ${row.number} marqué ${status.toLowerCase()}.` });
      },
    });
  return (
    <Sheet
      title={`${label} : ${row.number}`}
      description={`${companyName(row.client)} · ${row.subject} · noté à la main, sans signature électronique`}
      onClose={onClose}
      foot={<Button label={label} disabled={!day || !!wrong} onPress={decide} />}
    >
      <DateField label={dayLabel} value={day} error={wrong} onChange={setDay} />
    </Sheet>
  );
}
