import { formatDate, formatExact, PLAN_STATE_LABELS, plansData, todayInParis, type CaseDetail, type PaymentPlan } from '@legarec/contracts';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { Badge, Button, Card, css, Empty, Fact, Failure, Loading, Row, Txt } from '../../ui/kit';
import { installmentBadge, isOpen, paid, paidAmount, PLAN_TONE, remindable } from '../plans/plans';
import { usePlanActions } from '../plans/usePlanActions';

const start = (plan: PaymentPlan) => plan.installments[0]?.date ?? '';

/** The plans of one case: the one that runs first, then the others from the newest. */
export function CasePlans({ data, onPropose }: { data: CaseDetail; onPropose: () => void }) {
  const { data: all, error, refetch } = useApi(plansData, '/payment-plans');
  if (!all) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const plans = all.plans.filter((plan) => plan.caseId === data.id).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || start(b).localeCompare(start(a)));
  const propose = data.canAct && !plans.some(isOpen) && <Button look="secondary" label="Proposer un échéancier" onPress={onPropose} />;
  if (!plans.length)
    return (
      <Empty
        title="Aucun échéancier pour ce débiteur"
        text={data.canAct ? 'Étalez le solde en mensualités : le débiteur signe le plan dans son espace paiement.' : undefined}
      >
        {propose}
      </Empty>
    );
  return (
    <>
      {plans.map((plan) => (
        <Plan key={plan.id} plan={plan} onRevise={onPropose} />
      ))}
      {propose}
    </>
  );
}

function Plan({ plan, onRevise }: { plan: PaymentPlan; onRevise: () => void }) {
  const { remind, notify, cancel, discard } = usePlanActions();
  const today = todayInParis();
  return (
    <Card
      title={isOpen(plan) ? 'Échéancier en cours' : `Échéancier du ${formatDate(start(plan))}`}
      action={<Badge label={PLAN_STATE_LABELS[plan.state]} tone={PLAN_TONE[plan.state]} />}
    >
      <Txt color="text-2">
        {formatExact(plan.total)} en {plan.installments.length} mensualités
      </Txt>
      <Fact label="Payé" value={formatExact(paidAmount(plan))} />
      <Fact label="Mensualités payées" value={`${paid(plan)} sur ${plan.installments.length}`} />
      {plan.state === 'WAITING_DEBTOR' && !!plan.expiresOn && <Txt kind="small">Expire le {formatDate(plan.expiresOn)} s’il n’est pas signé.</Txt>}
      {!!plan.cancelReason && <Txt kind="small">Motif : {plan.cancelReason}</Txt>}
      <View>
        {plan.installments.map((item, index) => {
          const badge = installmentBadge(item, today);
          return (
            <Row key={item.number} last={index === plan.installments.length - 1}>
              <View style={css.grow}>
                <Txt kind="strong">{formatExact(item.amount)}</Txt>
                <Txt kind="small">
                  {item.number}/{plan.installments.length} · {formatDate(item.date)}
                </Txt>
              </View>
              <Badge label={badge.label} tone={badge.tone} />
            </Row>
          );
        })}
      </View>
      {plan.canAct && isOpen(plan) && (
        <>
          {plan.state === 'WAITING_DEBTOR' && <Button look="secondary" label="Prévenir le débiteur" onPress={() => notify(plan)} />}
          {remindable(plan) && <Button look="secondary" label="Envoyer un rappel" onPress={() => remind(plan)} />}
          <Button look="secondary" icon="edit" label="Modifier le plan" onPress={onRevise} />
          {!plan.canDelete && <Button look="danger" label="Annuler le plan" onPress={() => cancel(plan)} />}
        </>
      )}
      {plan.canDelete && <Button look="danger" icon="trash" label="Supprimer l’échéancier" onPress={() => discard(plan)} />}
    </Card>
  );
}
