import {
  companyName,
  formatDate,
  formatExact,
  parseCents,
  PLAN_STATE_LABELS,
  planApprovals,
  planDates,
  planProposed,
  planSimulation,
  plansData,
  OPEN_PLAN_STATES,
  SENDING_REFUSALS,
  splitPlan,
  todayInParis,
  type PaymentPlan,
  type PlanSimulation,
} from '@legarec/contracts';
import { Alerte, Bouton, Champ, ChoixCartes, EtatListe, FenetreModale, useConfirm, useToast, BoutonLibre, Depliant } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import { METHOD } from './PlanCard';
import css from './Plans.module.css';

/**
 * « Proposer un échéancier » and « Modifier le plan » in a window over the page (21/12/2026, « Ajouter modal pour créer un
 * échéancier plutôt qu'une page entière séparée »): from the debtor, from Échéanciers and from a call. `onDone` once the
 * plan is sent, `onClose` when the window is left without sending.
 */
export function PlanDialog({
  caseId,
  revising = null,
  onClose,
  onDone,
}: {
  caseId: string;
  revising?: PaymentPlan | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { data, error, refetch } = useApi(planSimulation, `/payment-plans/simulation/${encodeURIComponent(caseId)}`);
  // One open plan per case: « Proposer un échéancier » on a case that has one changes it (21/12/2026), as the API asks.
  const plans = useApi(plansData, '/payment-plans', { enabled: !revising });
  const running = revising ?? plans.data?.plans.find((plan) => plan.caseId === caseId && OPEN_PLAN_STATES.includes(plan.state)) ?? null;
  const ready = data && (revising || plans.data);
  return (
    <FenetreModale
      open
      size="form"
      title={running ? 'Modifier l’échéancier' : 'Proposer un échéancier'}
      description={data ? `${companyName(data.debtor)} · ${companyName(data.creditor)}` : undefined}
      onClose={onClose}
    >
      {ready ? (
        <div className={layout.stack}>
          {running && !revising && (
            <Alerte
              tone="info"
              compact
              text={`Un échéancier est déjà en cours pour ce débiteur (${PLAN_STATE_LABELS[running.state]}) : celui-ci le remplacera, à signer de nouveau.`}
            />
          )}
          <Simulator key={running?.id ?? 'new'} simulation={data} revising={running} onDone={onDone} />
        </div>
      ) : error || plans.error ? (
        <EtatListe
          kind="error"
          compact
          title="Simulation impossible"
          text="Ce dossier n’est pas accessible ou n’est pas le vôtre."
          onAction={() => void refetch()}
        />
      ) : (
        <EtatListe kind="loading" compact />
      )}
    </FenetreModale>
  );
}

/** The months a plan may have, as the API takes them. */
const MONTHS = Array.from({ length: 23 }, (_, index) => index + 2);

/**
 * The simulator of a case. With `revising`, « Modifier le plan » (17/12/2026): the new plan replaces the open one in the
 * same step, which is cancelled; its approvals and its signature are asked again.
 */
function Simulator({ simulation, revising, onDone }: { simulation: PlanSimulation; revising: PaymentPlan | null; onDone: () => void }) {
  // The months of the mandate of the creditor without its consent, else those of Paramètres (17/12/2026).
  const threshold = simulation.thresholdMonths;
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [months, setMonths] = useState(revising?.installments.length ?? 4);
  const [method, setMethod] = useState<'TRANSFER' | 'CHEQUE'>(revising?.method ?? 'TRANSFER');
  // « Le débiteur peut payer » (22/12/2026): what they say they can pay each month gives the number of months.
  const [capacity, setCapacity] = useState('');
  const monthly = parseCents(capacity);
  const shortest = monthly && monthly > 0 ? MONTHS.find((count) => (splitPlan(simulation.balance, count)[0] ?? 0) <= monthly) : undefined;
  const amounts = splitPlan(simulation.balance, months);
  const approvals = planApprovals(months, threshold, simulation.ownedByDirector);
  const dates = planDates(months, todayInParis());
  const last = `${dates.at(-1) ?? ''}T00:00:00Z`;
  const unit = amounts[0] ?? 0;
  const lastAmount = amounts.at(-1) ?? 0;
  // « 4 × 1 200.00 € », or « 3 × 1 200.00 € puis 1 150.00 € » when the last one makes up the balance.
  const schedule = lastAmount === unit ? `${months} × ${formatExact(unit)}` : `${months - 1} × ${formatExact(unit)} puis ${formatExact(lastAmount)}`;
  const needs = approvals.length > 0;
  const submit = () =>
    confirm({
      title: revising
        ? `Remplacer l’échéancier de ${companyName(simulation.debtor)} ?`
        : needs
          ? `Demander l’accord de ${companyName(simulation.creditor)} ?`
          : `Proposer cet échéancier à ${companyName(simulation.debtor)} ?`,
      body: `${revising ? 'L’échéancier en cours est annulé et remplacé par celui-ci, à signer de nouveau par le débiteur. ' : ''}${
        needs
          ? `Le plan dépasse ${threshold} mois : ${approvals.includes('COLLECTION_MANAGER') ? 'il part en validation chez le Responsable du recouvrement, puis' : 'il part'} chez le créancier. Une fois accepté, « Prévenir le débiteur » l’envoie à la signature.`
          : 'Un e-mail part au débiteur : son bouton ouvre l’espace paiement, où l’échéancier se lit et se signe. Si une règle d’envoi l’empêche, le message suivant le dit.'
      }`,
      confirmLabel: revising ? 'Remplacer le plan' : needs ? 'Envoyer la demande' : 'Envoyer au débiteur',
      details: [
        ...(revising
          ? [{ k: 'Plan remplacé', v: `${formatExact(revising.total)} en ${revising.installments.length} mensualités · ${PLAN_STATE_LABELS[revising.state]}` }]
          : []),
        { k: 'Débiteur', v: companyName(simulation.debtor) },
        { k: 'Créancier', v: companyName(simulation.creditor) },
        { k: 'Montant', v: formatExact(simulation.balance) },
        { k: 'Mensualités', v: schedule },
        { k: 'Échéances', v: `du ${formatDate(`${dates[0] ?? ''}T00:00:00Z`)} au ${formatDate(last)}` },
        { k: 'Mode de paiement', v: METHOD[method] },
      ],
      onConfirm: async () => {
        const { notice } = revising
          ? await change(`/payment-plans/${revising.id}/revision`, {
              body: { months, method, expected: simulation.balance, version: revising.version },
              schema: planProposed,
            })
          : await change('/payment-plans', {
              body: { caseId: simulation.caseId, months, method, expected: simulation.balance },
              schema: planProposed,
            });
        // The plan is proposed whatever becomes of its e-mail (26/12/2026): held back, « Prévenir le débiteur » sends it later.
        const held = notice !== null && notice !== 'SENT' ? notice : null;
        const told = held ? ` L’e-mail au débiteur n’est pas parti : ${SENDING_REFUSALS[held]}.` : notice === 'SENT' ? ' E-mail envoyé au débiteur.' : '';
        toast({
          tone: held ? 'info' : 'success',
          message:
            (revising
              ? `Échéancier de ${companyName(simulation.debtor)} remplacé par la nouvelle version.`
              : needs
                ? `Demande d’accord envoyée à ${companyName(simulation.creditor)}.`
                : `Échéancier proposé à ${companyName(simulation.debtor)}, en attente de signature.`) + told,
        });
        onDone();
      },
    });
  return (
    <div className={layout.stack}>
      {/* What the plan comes to, before how it is set (22/12/2026). */}
      <div className={css.offer} role="status" aria-label="Échéancier proposé">
        <strong>{schedule}</strong>
        <span>
          Solde à étaler : {formatExact(simulation.balance)} · du {formatDate(`${dates[0] ?? ''}T00:00:00Z`)} au {formatDate(last)}
        </span>
      </div>
      <Champ
        label="Le débiteur peut payer, par mois"
        type="text"
        inputMode="decimal"
        value={capacity}
        placeholder="Exemple : 500"
        help={
          !capacity.trim()
            ? 'Facultatif : le nombre de mensualités est calculé d’après ce montant.'
            : !monthly || monthly <= 0
              ? 'Indiquez un montant en euros.'
              : shortest
                ? `${shortest} mensualités suffisent${shortest > threshold ? `, avec l’accord du créancier (plus de ${threshold} mois)` : ''}.`
                : `Même en ${MONTHS.at(-1)} mensualités, il faudrait ${formatExact(splitPlan(simulation.balance, MONTHS.at(-1)!)[0] ?? 0)} par mois.`
        }
        onChange={(value) => {
          setCapacity(value);
          const cents = parseCents(value);
          const count = cents && cents > 0 ? MONTHS.find((each) => (splitPlan(simulation.balance, each)[0] ?? 0) <= cents) : undefined;
          if (count) setMonths(count);
        }}
      />
      <div className={layout.text}>
        <span className={layout.muted} id="nb-mensualites">
          Nombre de mensualités
        </span>
        <div className={css.stepper} role="group" aria-labelledby="nb-mensualites">
          <Bouton
            variant="secondary"
            size="lg"
            icon="minus"
            iconOnly
            label="Une mensualité de moins"
            disabled={months <= MONTHS[0]!}
            onPress={() => setMonths(months - 1)}
          />
          <strong aria-live="polite" className={css.months}>
            {months}
            <span className={layout.muted}> mois</span>
          </strong>
          <Bouton
            variant="secondary"
            size="lg"
            icon="plus"
            iconOnly
            label="Une mensualité de plus"
            disabled={months >= MONTHS.at(-1)!}
            onPress={() => setMonths(months + 1)}
          />
        </div>
        {/* The usual durations in one click (20/12/2026); beyond the threshold they ask the creditor too. */}
        <div className={css.durations} role="group" aria-label="Durées courantes">
          {[3, 6, 10, 12].map((count) => (
            <BoutonLibre key={count} className={css.duration} aria-pressed={months === count} onClick={() => setMonths(count)}>
              <strong>{count} mois</strong>
              <span>{formatExact(splitPlan(simulation.balance, count)[0] ?? 0)} / mois</span>
              {count > threshold && <span>Accord du créancier</span>}
            </BoutonLibre>
          ))}
        </div>
        <span className={layout.hint}>Jusqu’à {threshold} mois, sans accord du créancier.</span>
      </div>
      {/* Every installment, as the debtor will read it (20/12/2026). */}
      <Depliant className={css.schedule} title={`Voir les ${months} échéances`}>
        <ol aria-label="Échéances du plan">
          {dates.map((day, index) => (
            <li key={day}>
              <span>{formatDate(`${day}T00:00:00Z`)}</span>
              <strong>{formatExact(amounts[index] ?? 0)}</strong>
            </li>
          ))}
        </ol>
      </Depliant>
      {needs && (
        <Alerte
          tone="warning"
          compact
          text={`Plus de ${threshold} mois : la convention de ${companyName(simulation.creditor)} exige son accord. Une demande lui sera envoyée${approvals.includes('COLLECTION_MANAGER') ? ' après validation du Responsable du recouvrement' : ''}.`}
        />
      )}
      <ChoixCartes
        label="Mode de paiement"
        layout="grid"
        value={method}
        options={[
          { value: 'TRANSFER', label: 'Virement', icon: 'bank' },
          { value: 'CHEQUE', label: 'Chèque', icon: 'cheque' },
        ]}
        onChange={(value) => setMethod(value === 'CHEQUE' ? 'CHEQUE' : 'TRANSFER')}
      />
      <Bouton size="lg" full label={revising ? 'Remplacer le plan' : needs ? 'Demander l’accord du créancier' : 'Proposer au débiteur'} onPress={submit} />
    </div>
  );
}
