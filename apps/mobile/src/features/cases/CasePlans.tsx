import { formatDate, formatExact, OPEN_PLAN_STATES, PLAN_STATE_LABELS, plansData, todayInParis, type CaseDetail, type PaymentPlan } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi, useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Empty, Fact, Failure, Loading, Notice, Row, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { nameOf, refusalOf } from './shared';

const TONE: Record<PaymentPlan['state'], Tone> = {
  ON_TRACK: 'success',
  DEFAULT: 'danger',
  PENDING_MANAGER: 'warning',
  WAITING_CREDITOR: 'info',
  WAITING_DEBTOR: 'info',
  DONE: 'neutral',
  CANCELLED: 'neutral',
  EXPIRED: 'warning',
};
const isOpen = (plan: PaymentPlan) => OPEN_PLAN_STATES.includes(plan.state);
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
        <Plan key={plan.id} plan={plan} debtor={nameOf(data)} onRevise={onPropose} />
      ))}
      {propose}
    </>
  );
}

function Plan({ plan, debtor, onRevise }: { plan: PaymentPlan; debtor: string; onRevise: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [refusal, setRefusal] = useState('');
  const today = todayInParis();
  const paid = plan.installments.filter((item) => item.state === 'PAID');
  const next = plan.installments.find((item) => item.state === 'UPCOMING');
  const summary = `${formatExact(plan.total)} en ${plan.installments.length} mensualités`;
  const state = { k: 'État', v: PLAN_STATE_LABELS[plan.state] };
  const remind = (due: NonNullable<typeof next>) =>
    confirm({
      title: `Envoyer un rappel à ${debtor} ?`,
      body: 'Un e-mail rappelle la prochaine échéance à l’adresse principale du dossier, avec le lien de l’espace paiement.',
      confirmLabel: 'Envoyer le rappel',
      details: [
        { k: 'Débiteur', v: debtor },
        { k: 'Échéance', v: `${due.number}/${plan.installments.length} · ${formatDate(due.date)} · ${formatExact(due.amount)}` },
      ],
      onConfirm: async () => {
        setRefusal('');
        try {
          await change(`/payment-plans/${plan.id}/reminder`, { body: { number: due.number, amount: due.amount } });
        } catch (error) {
          const reason = refusalOf(error);
          if (!reason) throw error;
          return setRefusal(reason.text);
        }
        toast({ message: `Rappel de l’échéance envoyé à ${debtor} par e-mail.` });
      },
    });
  const cancel = () =>
    confirm({
      tone: 'danger',
      title: `Annuler l’échéancier de ${debtor} ?`,
      body: 'Le plan est clos et les échéances restantes ne sont plus attendues. Les relances reprennent selon le scénario du créancier ; le créancier voit l’annulation dans son espace.',
      confirmLabel: 'Annuler le plan',
      cancelLabel: 'Garder le plan',
      reasonLabel: 'Motif de l’annulation',
      reasonPlaceholder: 'Ex. : paiement intégral reçu autrement, accord rompu par le débiteur…',
      details: [{ k: 'Plan', v: `${summary} · ${paid.length} payée${paid.length > 1 ? 's' : ''}` }, state],
      onConfirm: async (reason) => {
        await change(`/payment-plans/${plan.id}/cancellation`, { body: { reason, version: plan.version } });
        toast({ message: `Échéancier de ${debtor} annulé, les relances reprennent.` });
      },
    });
  const discard = () =>
    confirm({
      tone: 'danger',
      title: `Supprimer l’échéancier de ${debtor} ?`,
      body: 'Ce plan n’a jamais été signé : il est effacé avec ses échéances. L’historique du dossier et le journal d’audit gardent la trace de sa suppression.',
      confirmLabel: 'Supprimer l’échéancier',
      cancelLabel: 'Garder l’échéancier',
      details: [{ k: 'Plan', v: summary }, state],
      onConfirm: async () => {
        await change(`/payment-plans/${plan.id}/deletion`, { body: { version: plan.version } });
        toast({ message: `Échéancier de ${debtor} supprimé.` });
      },
    });
  return (
    <Card
      title={isOpen(plan) ? 'Échéancier en cours' : `Échéancier du ${formatDate(start(plan))}`}
      action={<Badge label={PLAN_STATE_LABELS[plan.state]} tone={TONE[plan.state]} />}
    >
      <Txt color="text-2">{summary}</Txt>
      <Fact label="Payé" value={formatExact(paid.reduce((sum, item) => sum + item.amount, 0))} />
      <Fact label="Mensualités payées" value={`${paid.length} sur ${plan.installments.length}`} />
      {plan.state === 'WAITING_DEBTOR' && !!plan.expiresOn && <Txt kind="small">Expire le {formatDate(plan.expiresOn)} s’il n’est pas signé.</Txt>}
      {!!plan.cancelReason && <Txt kind="small">Motif : {plan.cancelReason}</Txt>}
      <View>
        {plan.installments.map((item, index) => {
          const late = item.state === 'UPCOMING' && item.date < today;
          const [label, tone]: [string, Tone] =
            item.state === 'PAID'
              ? ['Payée', 'success']
              : item.state === 'MISSED'
                ? ['Impayée', 'danger']
                : late
                  ? ['En retard', 'warning']
                  : ['À venir', 'neutral'];
          return (
            <Row key={item.number} last={index === plan.installments.length - 1}>
              <View style={css.grow}>
                <Txt kind="strong">{formatExact(item.amount)}</Txt>
                <Txt kind="small">
                  {item.number}/{plan.installments.length} · {formatDate(item.date)}
                </Txt>
              </View>
              <Badge label={label} tone={tone} />
            </Row>
          );
        })}
      </View>
      {!!refusal && <Notice tone="danger" text={`Le rappel n’est pas parti : ${refusal}.`} />}
      {plan.canAct && isOpen(plan) && (
        <>
          {next && (plan.state === 'ON_TRACK' || plan.state === 'DEFAULT') && (
            <Button look="secondary" label="Envoyer un rappel" onPress={() => remind(next)} />
          )}
          <Button look="secondary" icon="edit" label="Modifier le plan" onPress={onRevise} />
          {!plan.canDelete && <Button look="danger" label="Annuler le plan" onPress={cancel} />}
        </>
      )}
      {plan.canDelete && <Button look="danger" icon="trash" label="Supprimer l’échéancier" onPress={discard} />}
    </Card>
  );
}
