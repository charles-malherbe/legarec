import { formatDate, OPEN_PLAN_STATES, plansData, type CaseDetail, type PaymentPlan } from '@legarec/contracts';
import { Bouton, Carte, EtatListe } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useApi } from '../../app/data';
import { PlanCard } from './PlanCard';

/** The plan running first, then the others from the newest: a case has one open plan at most. */
const order = (left: PaymentPlan, right: PaymentPlan) =>
  Number(OPEN_PLAN_STATES.includes(right.state)) - Number(OPEN_PLAN_STATES.includes(left.state)) ||
  (right.installments[0]?.date ?? '').localeCompare(left.installments[0]?.date ?? '');

/**
 * The tab « Échéancier » of a debtor (21/12/2026, « une fois affiché, faire en sorte qu'elle soit sur une sous-page de la
 * page débiteurs »): the plans of this case as Échéanciers shows them, with the same actions; « Proposer un échéancier »
 * when there is none running.
 */
export function CasePlans({ data, onPropose, onRevise }: { data: CaseDetail; onPropose: () => void; onRevise: (plan: PaymentPlan) => void }) {
  const { data: plans, error, refetch } = useApi(plansData, '/payment-plans');
  if (!plans)
    return (
      <Carte title="Échéancier">{error ? <EtatListe kind="error" compact onAction={() => void refetch()} /> : <EtatListe kind="loading" compact />}</Carte>
    );
  const mine = plans.plans.filter((plan) => plan.caseId === data.id).sort(order);
  const running = mine.some((plan) => OPEN_PLAN_STATES.includes(plan.state));
  return (
    <div className={layout.stack}>
      {mine.length === 0 ? (
        <Carte title="Échéancier">
          <EtatListe
            kind="empty"
            compact
            title="Aucun échéancier pour ce débiteur"
            text={data.canAct ? 'Étalez le solde en mensualités : le débiteur signe le plan dans son espace paiement.' : undefined}
            actionLabel={data.canAct ? 'Proposer un échéancier' : undefined}
            onAction={data.canAct ? onPropose : undefined}
          />
        </Carte>
      ) : (
        mine.map((plan, index) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            title={
              index === 0 && OPEN_PLAN_STATES.includes(plan.state) ? 'Échéancier en cours' : `Échéancier du ${formatDate(plan.installments[0]?.date ?? '')}`
            }
            onRevise={onRevise}
          />
        ))
      )}
      {mine.length > 0 && !running && data.canAct && (
        <div className={layout.inline}>
          <Bouton variant="secondary" label="Proposer un échéancier" onPress={onPropose} />
        </div>
      )}
    </div>
  );
}
