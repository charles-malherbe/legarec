import {
  companyName,
  formatDate,
  formatExact,
  OPEN_PLAN_STATES,
  parseCents,
  PLAN_STATE_LABELS,
  planApprovals,
  planDates,
  planSimulation,
  plansData,
  splitPlan,
  todayInParis,
  type PaymentPlan,
  type PlanSimulation,
} from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi, useChange } from '../../lib/data';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Button, Fact, Failure, Field, Loading, Notice, Txt } from '../../ui/kit';

/** The months a plan may have, as the API takes them. */
const MONTHS = Array.from({ length: 23 }, (_, index) => index + 2);
const METHODS = [
  { value: 'TRANSFER', label: 'Virement' },
  { value: 'CHEQUE', label: 'Chèque' },
] as const;

/** « Proposer un échéancier », or « Modifier le plan » when the case has one open: it is replaced, to be signed again. */
export function PlanSheet({ caseId, onClose, onDone = onClose }: { caseId: string; onClose: () => void; onDone?: () => void }) {
  const simulation = useApi(planSimulation, `/payment-plans/simulation/${encodeURIComponent(caseId)}`);
  const plans = useApi(plansData, '/payment-plans');
  const running = plans.data?.plans.find((plan) => plan.caseId === caseId && OPEN_PLAN_STATES.includes(plan.state)) ?? null;
  const error = simulation.error ?? plans.error;
  if (simulation.data && plans.data) return <Simulator simulation={simulation.data} revising={running} onClose={onClose} onDone={onDone} />;
  const retry = () => {
    void simulation.refetch();
    void plans.refetch();
  };
  return (
    <Sheet title="Proposer un échéancier" onClose={onClose}>
      {error ? <Failure error={error} onRetry={retry} /> : <Loading />}
    </Sheet>
  );
}

function Simulator(props: { simulation: PlanSimulation; revising: PaymentPlan | null; onClose: () => void; onDone: () => void }) {
  const { simulation, revising, onClose, onDone } = props;
  const { balance, thresholdMonths: threshold } = simulation;
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [months, setMonths] = useState(revising?.installments.length ?? 4);
  const [method, setMethod] = useState<'TRANSFER' | 'CHEQUE'>(revising?.method ?? 'TRANSFER');
  /** What the debtor says they can pay each month gives the number of months. */
  const [capacity, setCapacity] = useState('');
  const [listed, setListed] = useState(false);
  const enough = (typed: string) => {
    const monthly = parseCents(typed);
    return monthly && monthly > 0 ? MONTHS.find((count) => (splitPlan(balance, count)[0] ?? 0) <= monthly) : undefined;
  };
  const shortest = enough(capacity);
  const amounts = splitPlan(balance, months);
  const approvals = planApprovals(months, threshold, simulation.ownedByDirector);
  const needs = approvals.length > 0;
  const dates = planDates(months, todayInParis());
  const unit = amounts[0] ?? 0;
  const last = amounts.at(-1) ?? 0;
  const schedule = last === unit ? `${months} × ${formatExact(unit)}` : `${months - 1} × ${formatExact(unit)} puis ${formatExact(last)}`;
  const span = `du ${formatDate(dates[0] ?? '')} au ${formatDate(dates.at(-1) ?? '')}`;
  const debtor = companyName(simulation.debtor);
  const creditor = companyName(simulation.creditor);
  const submit = () =>
    confirm({
      title: revising ? `Remplacer l’échéancier de ${debtor} ?` : needs ? `Demander l’accord de ${creditor} ?` : `Proposer cet échéancier à ${debtor} ?`,
      body: `${revising ? 'L’échéancier en cours est annulé et remplacé par celui-ci, à signer de nouveau par le débiteur. ' : ''}${
        needs
          ? `Le plan dépasse ${threshold} mois : ${approvals.includes('COLLECTION_MANAGER') ? 'il part en validation chez le Responsable du recouvrement, puis' : 'il part'} chez le créancier, puis chez le débiteur.`
          : 'Le débiteur reçoit le plan par e-mail avec un lien pour le signer dans son espace.'
      }`,
      confirmLabel: revising ? 'Remplacer le plan' : needs ? 'Envoyer la demande' : 'Envoyer au débiteur',
      details: [
        ...(revising
          ? [{ k: 'Plan remplacé', v: `${formatExact(revising.total)} en ${revising.installments.length} mensualités · ${PLAN_STATE_LABELS[revising.state]}` }]
          : []),
        { k: 'Débiteur', v: debtor },
        { k: 'Créancier', v: creditor },
        { k: 'Montant', v: formatExact(balance) },
        { k: 'Mensualités', v: schedule },
        { k: 'Échéances', v: span },
        { k: 'Mode de paiement', v: METHODS.find((item) => item.value === method)!.label },
      ],
      onConfirm: async () => {
        // The balance and the version that were shown: the API refuses a plan drawn from others.
        if (revising) await change(`/payment-plans/${revising.id}/revision`, { body: { months, method, expected: balance, version: revising.version } });
        else await change('/payment-plans', { body: { caseId: simulation.caseId, months, method, expected: balance } });
        toast({
          message: revising
            ? `Échéancier de ${debtor} remplacé par la nouvelle version.`
            : needs
              ? `Demande d’accord envoyée à ${creditor}.`
              : `Échéancier proposé à ${debtor}, en attente de signature.`,
        });
        onDone();
      },
    });
  return (
    <Sheet
      title={revising ? 'Modifier l’échéancier' : 'Proposer un échéancier'}
      description={`${debtor} · ${creditor}`}
      onClose={onClose}
      foot={<Button label={revising ? 'Remplacer le plan' : needs ? 'Demander l’accord du créancier' : 'Proposer au débiteur'} onPress={submit} />}
    >
      {revising && (
        <Notice
          tone="info"
          text={`Un échéancier est déjà en cours pour ce débiteur (${PLAN_STATE_LABELS[revising.state]}) : celui-ci le remplacera, à signer de nouveau.`}
        />
      )}
      <View accessibilityLiveRegion="polite">
        <Txt kind="figure">{schedule}</Txt>
        <Txt kind="small">
          Solde à étaler : {formatExact(balance)} · {span}
        </Txt>
      </View>
      <Field
        label="Le débiteur peut payer, par mois (€)"
        keyboardType="decimal-pad"
        placeholder="Exemple : 500"
        value={capacity}
        help={
          !capacity.trim()
            ? 'Facultatif : le nombre de mensualités est calculé d’après ce montant.'
            : !parseCents(capacity)
              ? 'Indiquez un montant en euros.'
              : shortest
                ? `${shortest} mensualités suffisent${shortest > threshold ? `, avec l’accord du créancier (plus de ${threshold} mois)` : ''}.`
                : `Même en ${MONTHS.at(-1)} mensualités, il faudrait ${formatExact(splitPlan(balance, MONTHS.at(-1)!)[0] ?? 0)} par mois.`
        }
        onChangeText={(value) => {
          setCapacity(value);
          const count = enough(value);
          if (count) setMonths(count);
        }}
      />
      <Select
        label="Nombre de mensualités"
        value={String(months)}
        help={`Jusqu’à ${threshold} mois, sans accord du créancier.`}
        options={MONTHS.map((count) => ({
          value: String(count),
          label: `${count} mois · ${formatExact(splitPlan(balance, count)[0] ?? 0)} par mois`,
          hint: count > threshold ? 'Accord du créancier' : undefined,
        }))}
        onChange={(value) => setMonths(Number(value))}
      />
      <Select label="Mode de paiement" value={method} options={METHODS} onChange={setMethod} />
      {needs && (
        <Notice
          tone="warning"
          text={`Plus de ${threshold} mois : la convention de ${creditor} exige son accord. Une demande lui sera envoyée${approvals.includes('COLLECTION_MANAGER') ? ' après validation du Responsable du recouvrement' : ''}.`}
        />
      )}
      <Button look="link" label={listed ? 'Masquer les échéances' : `Voir les ${months} échéances`} onPress={() => setListed(!listed)} />
      {listed && (
        <View style={{ gap: 8 }}>
          {dates.map((day, index) => (
            <Fact key={day} label={formatDate(day)} value={formatExact(amounts[index] ?? 0)} />
          ))}
        </View>
      )}
    </Sheet>
  );
}
