import {
  CALL_DISPUTE_REASONS,
  CALL_OUTCOMES,
  caseDetail,
  daysLater,
  formatCents,
  formatDate,
  parseCents,
  TCX_CODES,
  todayInParis,
  type CallDisputeReason,
  type CallOutcome,
  type CallQualification,
} from '@legarec/contracts';
import { api } from '@legarec/platform';
import { Bouton, Case, Champ, ChampNombre } from '@legarec/ui';
import { useEffect, useState } from 'react';
import type { Call } from '../native/bridge';
import css from './CallWindow.module.css';

interface Owed {
  number: string;
  due: string;
  amount: number;
}
/** « 1 250.50 », as a field of an amount shows it. */
const typed = (cents: number) => formatCents(cents).replace(/\s?€$/u, '');

/** What a sheet holds before its details: those of the other results stay empty, as the API asks. */
export const emptySheet = (outcome: CallOutcome, call: Call, announced: boolean): CallQualification => ({
  outcome,
  tcxCode: TCX_CODES[outcome],
  interlocutor: call.name.slice(0, 120),
  notes: '',
  promise: null,
  alreadyPaid: null,
  dispute: null,
  absent: null,
  months: null,
  recall: null,
  announced,
  sendRecap: false,
});

/**
 * The details of a result, noted without leaving the window of the call (26/12/2026, request of the user). Nothing is sent
 * from here: the recap by e-mail, the opinion of the creditor and « Autre date… » stay in the case and in the page of the calls.
 */
export function CallSheet({
  call,
  outcome,
  announced,
  onSave,
  onBack,
}: {
  call: Call;
  outcome: CallOutcome;
  announced: boolean;
  onSave: (sheet: CallQualification) => Promise<void>;
  onBack: () => void;
}) {
  const [notes, setNotes] = useState('');
  const [owed, setOwed] = useState<Owed[] | 'failed' | null>(null);
  const [invoices, setInvoices] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => daysLater(todayInParis(), 7));
  const [method, setMethod] = useState<'TRANSFER' | 'CHEQUE'>('TRANSFER');
  const [months, setMonths] = useState('6');
  const [recall, setRecall] = useState<'1h' | 'tomorrow' | 'friday'>('tomorrow');
  const [reason, setReason] = useState<CallDisputeReason>(CALL_DISPUTE_REASONS[0]);
  const [suspend, setSuspend] = useState(true);
  const [paidOn, setPaidOn] = useState(() => todayInParis());
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const promising = outcome === 'PROMISE_TO_PAY';
  useEffect(() => {
    if (!promising) return;
    let there = true;
    api(caseDetail, `/cases/${call.caseId}`).then(
      (found) => {
        if (!there) return;
        // Their principal still due, as the queue of the calls gives it.
        const left = found.invoices
          .map(({ number, due, figures }) => ({ number, due, amount: figures.principal - figures.paid }))
          .filter((item) => item.amount > 0);
        setOwed(left);
        // As the page of the calls does: the first invoice, whole.
        if (left[0]) {
          setInvoices([left[0].number]);
          setAmount(typed(left[0].amount));
        }
      },
      () => there && setOwed('failed'),
    );
    return () => {
      there = false;
    };
  }, [promising, call.caseId]);

  const cents = parseCents(amount);
  const missing = promising
    ? !cents
      ? 'Indiquez le montant promis.'
      : invoices.length === 0
        ? 'Cochez au moins une facture.'
        : null
    : outcome === 'ALREADY_PAID' && !reference.trim()
      ? 'Indiquez la référence du paiement.'
      : null;
  const blocked = missing ?? (announced ? null : 'Confirmez que l’annonce de l’enregistrement a été faite.');
  const save = async () => {
    if (blocked || saving) return;
    setSaving(true);
    await onSave({
      ...emptySheet(outcome, call, announced),
      notes: notes.trim(),
      promise: promising && cents ? { amount: cents, date, method, invoices } : null,
      alreadyPaid: outcome === 'ALREADY_PAID' ? { paidOn, reference: reference.trim() } : null,
      dispute: outcome === 'DISPUTE' ? { reason, suspendReminders: suspend, askCreditor: false } : null,
      months: outcome === 'PAYMENT_PLAN' ? Number(months) : null,
      recall: outcome === 'CALLBACK' ? recall : null,
    });
    setSaving(false);
  };
  return (
    <form
      aria-label={CALL_OUTCOMES.find(({ code }) => code === outcome)?.label}
      className={css.sheet}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void save();
        }
      }}
    >
      <div className={css.fields}>
        {promising && owed === null && <p role="status">Lecture des factures du dossier…</p>}
        {promising && owed === 'failed' && <p role="alert">Les factures n’ont pas pu être lues : notez la promesse dans le dossier.</p>}
        {promising && Array.isArray(owed) && (
          <>
            <div className={css.pair}>
              <ChampNombre label="Montant promis" kind="amount" min={0} suffix="€" value={amount} onChange={setAmount} />
              <Champ label="Date de paiement" type="date" value={date} onChange={setDate} />
            </div>
            <Champ
              label="Moyen de paiement"
              type="select"
              value={method}
              options={[
                { value: 'TRANSFER', label: 'Virement' },
                { value: 'CHEQUE', label: 'Chèque' },
              ]}
              onChange={(value) => setMethod(value as 'TRANSFER' | 'CHEQUE')}
            />
            <div role="group" aria-label="Factures concernées" className={css.invoices}>
              {owed.map((invoice) => (
                <Case
                  key={invoice.number}
                  checked={invoices.includes(invoice.number)}
                  label={`${invoice.number} · échue le ${formatDate(invoice.due).slice(0, 5)} · ${formatCents(invoice.amount)}`}
                  identifiers={[invoice.number]}
                  onToggle={(on) => setInvoices(on ? [...invoices, invoice.number] : invoices.filter((item) => item !== invoice.number))}
                />
              ))}
            </div>
          </>
        )}
        {outcome === 'PAYMENT_PLAN' && (
          <Champ label="Mensualités souhaitées" type="select" value={months} options={['3', '6', '8', '12']} onChange={setMonths} />
        )}
        {outcome === 'CALLBACK' && (
          <Champ
            label="Rappel"
            type="select"
            value={recall}
            options={[
              { value: '1h', label: 'Dans 1 h' },
              { value: 'tomorrow', label: 'Demain 10:00' },
              { value: 'friday', label: 'Vendredi 9:00' },
            ]}
            onChange={(value) => setRecall(value as typeof recall)}
          />
        )}
        {outcome === 'DISPUTE' && (
          <>
            <Champ
              label="Motif de la contestation"
              type="select"
              value={reason}
              options={[...CALL_DISPUTE_REASONS]}
              onChange={(value) => setReason(value as CallDisputeReason)}
            />
            <Case label="Suspendre les relances automatiques le temps de l'analyse" checked={suspend} onToggle={setSuspend} />
          </>
        )}
        {outcome === 'ALREADY_PAID' && (
          <div className={css.pair}>
            <Champ label="Payé le" type="date" value={paidOn} onChange={setPaidOn} />
            <Champ label="Référence du paiement" value={reference} placeholder="N° de virement, chèque…" onChange={setReference} />
          </div>
        )}
        <Champ label="Notes d'appel" type="textarea" rows={2} value={notes} onChange={setNotes} />
      </div>
      {blocked && <p className={css.muted}>{blocked}</p>}
      <div className={css.pair}>
        <Bouton full variant="secondary" label="Autre résultat" onPress={onBack} />
        <Bouton full label="Enregistrer" disabled={!!blocked} loading={saving} onPress={() => void save()} />
      </div>
    </form>
  );
}
