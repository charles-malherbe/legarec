import { companyName, formatDate, PLAN_STATE_LABELS, type PaymentPlan } from '@legarec/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';
import { euros } from '../../lib/cases';
import { Badge, css, Txt } from '../../ui/kit';
import { Line } from '../Line';
import { awaited, installmentBadge, isEnded, nameOf, overdue, paid, paidAmount, PLAN_TONE } from './plans';

const daysSince = (day: string, today: string) => Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
const show = (plan: PaymentPlan) => router.push({ pathname: '/echeanciers/[id]', params: { id: plan.id } });

/** What is awaited and since when: the amount late over every installment missed, else the next installment. */
function awaitedText(plan: PaymentPlan, today: string) {
  const item = awaited(plan);
  if (!item) return plan.endedOn ? `Clos le ${formatDate(plan.endedOn)}` : 'Aucune échéance attendue';
  const late = overdue(plan, today);
  const amount = late.length ? late.reduce((sum, each) => sum + each.amount, 0) : item.amount;
  return [`Échéance attendue le ${formatDate(item.date)}`, late.length > 1 ? `${late.length} échéances` : null, euros(amount)].filter(Boolean).join(' · ');
}

export function PlanLine({ plan, today }: { plan: PaymentPlan; today: string }) {
  const name = nameOf(plan);
  const left = isEnded(plan) ? `sur ${euros(plan.total)}` : `Reste ${euros(plan.total - paidAmount(plan))} sur ${euros(plan.total)}`;
  const late = overdue(plan, today)[0];
  const delay = late && `${daysSince(late.date, today)} j de retard`;
  const progress = `${paid(plan)} payée${paid(plan) > 1 ? 's' : ''} sur ${plan.installments.length}`;
  return (
    <Line
      label={[name, companyName(plan.creditor), PLAN_STATE_LABELS[plan.state], awaitedText(plan, today), delay, left, progress].filter(Boolean).join(', ')}
      onPress={() => show(plan)}
    >
      <Txt kind="strong" short>
        {name}
      </Txt>
      <Txt kind="small" short>
        {companyName(plan.creditor)} · {plan.identifier}
      </Txt>
      <Txt>{awaitedText(plan, today)}</Txt>
      <Txt kind="small">
        {left} · {progress}
      </Txt>
      <View style={css.wrap}>
        <Badge label={PLAN_STATE_LABELS[plan.state]} tone={PLAN_TONE[plan.state]} />
        {!!delay && (
          <Txt kind="label" color="danger-fg">
            {delay}
          </Txt>
        )}
      </View>
    </Line>
  );
}

/** One installment in the calendar by day: it opens its plan. */
export function InstallmentLine({ plan, item, today }: { plan: PaymentPlan; item: PaymentPlan['installments'][number]; today: string }) {
  const badge = installmentBadge(item, today);
  const place = `Échéance ${item.number}/${plan.installments.length}`;
  return (
    <Line label={`${nameOf(plan)}, ${place}, ${euros(item.amount)}, ${badge.label}`} onPress={() => show(plan)}>
      <View style={css.between}>
        <Txt kind="strong" short style={css.grow}>
          {nameOf(plan)}
        </Txt>
        <Txt kind="strong">{euros(item.amount)}</Txt>
      </View>
      <View style={css.wrap}>
        <Badge label={badge.label} tone={badge.tone} />
        <Txt kind="small">
          {place} · {companyName(plan.creditor)}
        </Txt>
      </View>
    </Line>
  );
}
