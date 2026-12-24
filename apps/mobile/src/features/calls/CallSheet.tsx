import {
  CALL_DISPUTE_REASONS,
  CALL_OUTCOMES,
  companyName,
  emailText,
  formatCents,
  formatDate,
  fullName,
  todayInParis,
  type CallTarget,
} from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useChange } from '../../lib/data';
import { explained } from '../../lib/refusals';
import { failureText, useConfirm, useToast } from '../../ui/feedback';
import { DateField, Select, Toggle } from '../../ui/forms';
import { Button, Card, css, Field, Problem, Txt } from '../../ui/kit';
import { useAct } from '../useAct';
import { useKeepTyped } from '../useKeepTyped';
import {
  asksCreditor,
  newDraft,
  nextAction,
  outcomeLabel,
  problemsOf,
  RECALLS,
  recapAddress,
  recapBlocked,
  SHEET_REFUSALS,
  sheetOf,
  typed,
  type Draft,
} from './sheet';

const WHO: [Draft['who'], string][] = [
  ['other', 'Autre personne de l’entreprise'],
  ['desk', 'Standard / accueil'],
  ['none', 'Personne non identifiée'],
];
type Problems = ReturnType<typeof problemsOf>;
interface PartProps {
  target: CallTarget;
  draft: Draft;
  set: (part: Partial<Draft>) => void;
  problems: Problems;
}

/** The result of a call, as the colleague heard it: saved at once, or after a confirmation when something leaves with it. */
export function CallSheet({ target }: { target: CallTarget }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { act } = useAct();
  const [draft, setDraft] = useState(() => newDraft(target, todayInParis()));
  const [touched, setTouched] = useState(false);
  const leave = useKeepTyped(touched);
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (part: Partial<Draft>) => {
    setDraft({ ...draft, ...part });
    setTouched(true);
  };
  const problems = tried ? problemsOf(draft) : {};
  const blocked = recapBlocked(draft, target);
  const recapTo = recapAddress(target);
  const path = `/calls/${target.caseId}/qualification`;

  const save = async () => {
    setTried(true);
    setFailed('');
    if (!draft.outcome || Object.keys(problemsOf(draft)).length > 0) return;
    const { sheet, sendings } = sheetOf(draft, target, draft.outcome);
    const label = outcomeLabel(draft.outcome);
    const store = async () => {
      await explained(change(path, { body: sheet }), (reason) => `La fiche n’a pas été enregistrée : ${reason}. Vos saisies sont conservées.`, SHEET_REFUSALS);
      leave();
      toast({
        message: `Fiche enregistrée pour ${companyName(target.debtor)} : ${label.toLowerCase()}.`,
        // A message that left cannot be taken back.
        undo: sendings.length ? undefined : () => void act(() => change(path, { method: 'DELETE' })),
      });
    };
    if (sendings.length)
      return confirm({
        title: 'Enregistrer la fiche et envoyer ?',
        body: 'Les envois partent immédiatement et sont ajoutés à l’historique du dossier.',
        details: [
          { k: 'Débiteur', v: companyName(target.debtor) },
          { k: 'Résultat', v: label },
          { k: 'Envois', v: sendings.join(' · ') },
        ],
        confirmLabel: 'Enregistrer et envoyer',
        onConfirm: store,
      });
    setBusy(true);
    try {
      await store();
    } catch (error) {
      setFailed(failureText(error));
      setBusy(false);
    }
  };
  return (
    <Card title="Qualifier l’appel">
      <Select
        label="Interlocuteur"
        value={draft.who}
        options={[
          { value: 'main' as const, label: [fullName(target.contact), target.role].filter(Boolean).join(' · ') || 'Contact du dossier' },
          ...WHO.map(([value, label]) => ({ value, label })),
        ]}
        onChange={(who) => set({ who })}
      />
      {draft.who === 'other' && (
        <Field
          label="Nom de l’interlocuteur"
          placeholder="Nom et prénom"
          maxLength={120}
          value={draft.otherName}
          onChangeText={(otherName) => set({ otherName })}
        />
      )}
      <Select
        label="Résultat de l’appel"
        value={draft.outcome}
        placeholder="Choisir un résultat"
        error={problems.outcome}
        options={CALL_OUTCOMES.map(({ code, label }) => ({ value: code, label }))}
        onChange={(outcome) => {
          set({ outcome });
          setTried(false);
        }}
      />
      <Outcome target={target} draft={draft} set={set} problems={problems} />
      <Txt color="text-2">
        <Txt kind="strong">Prochaine action :</Txt> {nextAction(draft, target)}
      </Txt>
      <Field label="Notes d’appel" multiline maxLength={5000} value={draft.notes} onChangeText={(notes) => set({ notes })} />
      <Toggle
        label={
          draft.outcome === 'PROMISE_TO_PAY'
            ? 'Envoyer l’e-mail de confirmation de promesse avec le lien de l’espace paiement'
            : 'Envoyer un récapitulatif de l’échange par e-mail'
        }
        description={blocked ?? `Depuis votre boîte e-mail, à ${emailText(recapTo ?? '')}, après confirmation.`}
        value={draft.recap && !blocked}
        disabled={!!blocked}
        onChange={(recap) => set({ recap })}
      />
      {!!failed && <Problem text={failed} />}
      <Button label="Enregistrer la fiche" icon="check" busy={busy} onPress={() => void save()} />
    </Card>
  );
}

/** What each result asks for. */
function Outcome({ target, draft, set, problems }: PartProps) {
  const [first] = target.invoices;
  const half = Math.round(target.amount / 2);
  switch (draft.outcome) {
    case 'PROMISE_TO_PAY':
      return (
        <>
          <Field
            label="Montant promis (€)"
            keyboardType="decimal-pad"
            value={draft.promise}
            error={problems.promise}
            onChangeText={(promise) => set({ promise })}
          />
          <View style={css.wrap}>
            {first && <Button look="secondary" label={`Facture · ${formatCents(first.amount)}`} onPress={() => set({ promise: typed(first.amount) })} />}
            <Button look="secondary" label={`La moitié · ${formatCents(half)}`} onPress={() => set({ promise: typed(half) })} />
            <Button look="secondary" label={`Totalité · ${formatCents(target.amount)}`} onPress={() => set({ promise: typed(target.amount) })} />
          </View>
          <DateField label="Date de paiement" value={draft.promiseDate} onChange={(promiseDate) => set({ promiseDate })} />
          <Select
            label="Moyen de paiement"
            value={draft.method}
            options={[
              { value: 'TRANSFER', label: 'Virement' },
              { value: 'CHEQUE', label: 'Chèque' },
            ]}
            onChange={(method) => set({ method })}
          />
          <View>
            <Txt kind="label" color="text-2">
              Factures concernées
            </Txt>
            {target.invoices.map((invoice) => (
              <Toggle
                key={invoice.number}
                label={invoice.number}
                description={`Échue le ${formatDate(invoice.due)} · ${formatCents(invoice.amount)}`}
                value={draft.invoices.includes(invoice.number)}
                onChange={(on) => set({ invoices: on ? [...draft.invoices, invoice.number] : draft.invoices.filter((item) => item !== invoice.number) })}
              />
            ))}
            {!!problems.invoices && <Problem text={problems.invoices} />}
          </View>
        </>
      );
    case 'PAYMENT_PLAN': {
      const months = Number(draft.months);
      const beyond = months > target.planMonths;
      return (
        <>
          <Select
            label="Mensualités souhaitées"
            value={draft.months}
            options={(['3', '6', '8', '12'] as const).map((value) => ({ value, label: value }))}
            onChange={(value) => set({ months: value })}
          />
          <Txt>
            {months} mensualités de {formatCents(Math.ceil(target.amount / months / 100) * 100)} pour {formatCents(target.amount)}
          </Txt>
          <Txt kind="label" color={beyond ? 'danger-fg' : 'success-fg'}>
            {beyond
              ? `Plus de ${target.planMonths} mois : validation d’un responsable puis accord du créancier.`
              : 'Dans la limite autorisée : envoi direct au débiteur.'}
          </Txt>
        </>
      );
    }
    case 'CALLBACK':
      return (
        <Select
          label="Rappel prévu"
          value={draft.recall}
          options={RECALLS.map(({ value, label }) => ({ value, label }))}
          help={draft.recall === 'custom' ? undefined : 'Ajouté à votre file et à l’agenda.'}
          onChange={(recall) => set({ recall })}
        />
      );
    case 'DISPUTE':
      return (
        <>
          <Select
            label="Motif de la contestation"
            value={draft.reason}
            options={CALL_DISPUTE_REASONS.map((value) => ({ value, label: value }))}
            onChange={(reason) => set({ reason })}
          />
          <Toggle label="Suspendre les relances automatiques le temps de l’analyse" value={draft.suspend} onChange={(suspend) => set({ suspend })} />
          <Toggle
            label="Demander l’avis du créancier dans son espace"
            description={target.creditorAccounts === 0 ? 'Aucun compte actif dans l’espace de ce créancier : personne ne pourrait lire la demande.' : undefined}
            value={asksCreditor(draft, target)}
            disabled={target.creditorAccounts === 0}
            onChange={(askCreditor) => set({ askCreditor })}
          />
        </>
      );
    case 'ALREADY_PAID':
      return (
        <>
          <DateField label="Payé le" value={draft.paidOn} max={todayInParis()} onChange={(paidOn) => set({ paidOn })} />
          <Field
            label="Référence du paiement"
            placeholder="N° de virement, chèque…"
            maxLength={100}
            value={draft.paymentReference}
            error={problems.paymentReference}
            onChangeText={(paymentReference) => set({ paymentReference })}
          />
        </>
      );
    case 'ABSENT':
      return (
        <>
          <Toggle label="Message vocal laissé (sans mention du montant ni de la dette)" value={draft.voicemail} onChange={(voicemail) => set({ voicemail })} />
          <Toggle label="Envoyer un SMS avec le lien de l’espace paiement au mobile" value={draft.smsLink} onChange={(smsLink) => set({ smsLink })} />
        </>
      );
    case 'WRONG_NUMBER':
      return <Txt kind="small">Marquez le numéro appelé comme invalide ci-dessus, ou choisissez un autre numéro du débiteur.</Txt>;
    default:
      return null;
  }
}
