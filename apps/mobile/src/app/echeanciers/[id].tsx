import { companyName, formatDate, formatExact, PLAN_STATE_LABELS, plansData, todayInParis, type PaymentPlan } from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { CaseName } from '../../features/CaseName';
import { installmentBadge, isOpen, METHOD, nameOf, next, paid, paidAmount, PLAN_TONE, remindable } from '../../features/plans/plans';
import { PlanSheet } from '../../features/plans/PlanSheet';
import { Signature } from '../../features/plans/SignatureProof';
import { usePlanActions } from '../../features/plans/usePlanActions';
import { useApi } from '../../lib/data';
import { Badge, Button, Card, css, Empty, Fact, Failure, PageOutline, Row, Txt } from '../../ui/kit';

/** What a plan says of its life: the version it replaced, its expiry before signature, its end. */
const factsOf = (plan: PaymentPlan) =>
  [
    plan.officer ? `Gestionnaire : ${plan.officer}` : 'Sans gestionnaire',
    plan.replacesOn && `Remplace l’échéancier du ${formatDate(plan.replacesOn)}`,
    plan.state === 'WAITING_DEBTOR' && plan.expiresOn && `Expire le ${formatDate(plan.expiresOn)} s’il n’est pas signé`,
    plan.endedOn &&
      `${{ DONE: 'Terminé', CANCELLED: 'Annulé', EXPIRED: 'Expiré sans signature' }[plan.state as 'DONE' | 'CANCELLED' | 'EXPIRED'] ?? 'Clos'} le ${formatDate(plan.endedOn)}`,
    plan.cancelReason && `Motif : ${plan.cancelReason}`,
  ].filter((line): line is string => typeof line === 'string' && line !== '');

export default function Plan() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isPending, isRefetching, refetch } = useApi(plansData, '/payment-plans');
  const { remind, notify, cancel, discard } = usePlanActions();
  const [revising, setRevising] = useState(false);
  if (isPending) return <PageOutline />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  const plan = data.plans.find((item) => item.id === id);
  if (!plan) return <Empty title="Échéancier introuvable" text="Il a été supprimé ou n’est plus suivi par vous." />;
  const today = todayInParis();
  const acts = plan.canAct && isOpen(plan);
  return (
    <ScrollView contentContainerStyle={css.page} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}>
      <Card>
        <CaseName caseId={plan.caseId} name={nameOf(plan)} text={companyName(plan.creditor)} />
        <Badge label={PLAN_STATE_LABELS[plan.state]} tone={PLAN_TONE[plan.state]} />
        <View style={{ gap: 6 }}>
          <Fact label="Plan" value={`${formatExact(plan.total)} en ${plan.installments.length} mensualités`} strong />
          <Fact label="Payé" value={formatExact(paidAmount(plan))} />
          <Fact label="Reste" value={formatExact(plan.total - paidAmount(plan))} />
          <Fact label="Mensualités payées" value={`${paid(plan)} sur ${plan.installments.length}`} />
          <Fact label="Prochaine" value={next(plan) ? formatDate(next(plan)!.date) : '—'} />
          <Fact label="Mode" value={METHOD[plan.method]} />
        </View>
        <View>
          {factsOf(plan).map((line) => (
            <Txt key={line} kind="small">
              {line}
            </Txt>
          ))}
        </View>
        {plan.signature && <Signature key={plan.id} planId={plan.id} signature={plan.signature} />}
      </Card>
      <Card title="Mensualités">
        <View>
          {plan.installments.map((item, index) => {
            const badge = installmentBadge(item, today);
            return (
              <Row key={item.number} last={index === plan.installments.length - 1}>
                <View accessible style={[css.between, css.grow]}>
                  <Txt kind="small">{item.number}</Txt>
                  <View style={css.grow}>
                    <Txt>{formatDate(item.date)}</Txt>
                    <Txt kind="strong">{formatExact(item.amount)}</Txt>
                  </View>
                  <Badge label={badge.label} tone={badge.tone} />
                </View>
              </Row>
            );
          })}
        </View>
      </Card>
      {acts && plan.state === 'WAITING_DEBTOR' && <Button icon="send" label="Prévenir le débiteur" onPress={() => notify(plan)} />}
      {acts && plan.state !== 'WAITING_DEBTOR' && (
        <Button
          icon="send"
          label="Envoyer un rappel"
          disabled={!remindable(plan)}
          hint={next(plan) ? undefined : 'Aucune échéance à venir'}
          onPress={() => remind(plan)}
        />
      )}
      {acts && <Button look="secondary" icon="edit" label="Modifier le plan" onPress={() => setRevising(true)} />}
      {acts && !plan.canDelete && <Button look="danger" label="Annuler le plan" onPress={() => cancel(plan)} />}
      {plan.canDelete && <Button look="danger" icon="trash" label="Supprimer l’échéancier" onPress={() => discard(plan, () => router.back())} />}
      {/* A plan revised is cancelled: the new one is in the list. */}
      {revising && <PlanSheet caseId={plan.caseId} onClose={() => setRevising(false)} onDone={() => router.back()} />}
    </ScrollView>
  );
}
