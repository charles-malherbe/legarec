import {
  companyName,
  directs,
  ENDED_PLAN_STATES,
  formatCents,
  formatDate,
  PLAN_STATE_LABELS,
  todayInParis,
  type PaymentPlan,
  type SendingOutcome,
} from '@legarec/contracts';
import { Badge, Bouton, Icone, Pagination, Progression, Tableau, TexteIdentifiants, useConfirm, useToast, type EtatListeProps, BoutonLibre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { counted, eachOf, namesOf } from '../../shared/groupAction';
import { pageOf } from '../../shared/paging';
import { refusalOf } from '../cases/ReminderForm';
import { withSkipped } from '../documents/ComposePage';
import { debtorName, next, overdue, paid, paidAmount, PLAN_TONE, PlanDetail, remindable, useDiscardPlan } from './PlanCard';
import css from './Plans.module.css';

const euros = (cents: number) => formatCents(cents, { decimals: 'never' });
const daysSince = (day: string, today: string) => Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
const ended = (plan: PaymentPlan) => ENDED_PLAN_STATES.includes(plan.state);
/** The installment a plan waits for: the oldest one not paid. */
const awaited = (plan: PaymentPlan) => (ended(plan) ? undefined : plan.installments.find((item) => item.state !== 'PAID'));
/** What asks for something first (22/12/2026): the plans in default, then the next installment, the ended ones last. */
export const byUrgency = (a: PaymentPlan, b: PaymentPlan) =>
  Number(ended(a)) - Number(ended(b)) ||
  Number(b.state === 'DEFAULT') - Number(a.state === 'DEFAULT') ||
  (ended(a) ? (b.endedOn ?? '').localeCompare(a.endedOn ?? '') : (awaited(a)?.date ?? '').localeCompare(awaited(b)?.date ?? ''));

/** The plans, one per row; a click opens the detail of one under its row, with what can be done on it. */
export function PlansList({
  plans,
  state,
  open,
  onOpen,
  onRevise,
  refusals,
  onRefusal,
  beside,
}: {
  plans: PaymentPlan[];
  state?: Pick<EtatListeProps, 'kind' | 'title' | 'text' | 'actionLabel' | 'onAction'>;
  open: string | null;
  onOpen: (id: string | null) => void;
  onRevise: (plan: PaymentPlan) => void;
  refusals: Record<string, string | null>;
  onRefusal: (id: string, text: string | null) => void;
  /** The detail stands beside the list, not under its row (desktop application, 27/12/2026). */
  beside?: boolean;
}) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const discard = useDiscardPlan();
  /** Group actions on the list: the Director's alone (06/12/2026). */
  const groups = directs(useCurrentUser().role);
  const [chosen, setChosen] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const today = todayInParis();
  const paged = pageOf([...plans].sort(byUrgency), page, size);
  /** Question 221: by e-mail only, for the next installment, as it was shown; the API refuses one that has changed. */
  const picked = plans.filter((plan) => chosen.includes(plan.id) && remindable(plan));
  /** A sending: always confirmed, whatever the number (06/12/2026). */
  const remindMany = () =>
    confirm({
      title: `Envoyer un rappel à ${counted(picked.length, 'débiteur')} ?`,
      body: 'Chaque débiteur reçoit par e-mail le rappel de sa prochaine échéance, à l’adresse principale du dossier, avec le lien de l’espace paiement.',
      confirmLabel: 'Envoyer les rappels',
      details: [
        { k: 'Débiteurs', v: namesOf(picked.map(debtorName)) },
        { k: 'Échéances rappelées', v: formatCents(picked.reduce((sum, plan) => sum + (next(plan)?.amount ?? 0), 0)) },
      ],
      onConfirm: async () => {
        // Refused by a rule (409): not a failure, its reason is said as for the grouped reminders of Débiteurs.
        const skipped: SendingOutcome['skipped'] = [];
        const { done, failed } = await eachOf(picked, async (plan) => {
          const due = next(plan)!;
          try {
            await change(`/payment-plans/${plan.id}/reminder`, { body: { number: due.number, amount: due.amount } });
          } catch (error) {
            const reason = refusalOf(error);
            if (reason) skipped.push({ id: plan.id, reason: reason.code });
            throw error;
          }
        });
        // Refused or failed, a plan stays selected.
        setChosen(failed.map((plan) => plan.id));
        // Any other failure is told as before; the refusals follow, counted by reason (« 2 non envoyés : … »).
        const broken = failed.length - skipped.length;
        toast({
          message: withSkipped(
            { queued: done.length, skipped },
            broken
              ? `${counted(done.length, 'rappel')} envoyé${done.length > 1 ? 's' : ''} ; ${counted(broken, 'rappel')} n’${broken > 1 ? 'ont' : 'a'} pas pu partir, ${broken > 1 ? 'ils restent sélectionnés' : 'il reste sélectionné'}.`
              : done.length
                ? `${counted(done.length, 'rappel')} d’échéance envoyé${done.length > 1 ? 's' : ''} par e-mail.`
                : 'Aucun rappel n’est parti.',
          ),
          tone: broken || !done.length ? 'danger' : undefined,
        });
      },
    });
  return (
    <>
      <Tableau
        caption="Plans de paiement"
        hideCaption
        tight="fit"
        narrowCards="medium"
        bordered={false}
        // No scroll of its own: the detail of a plan opens inside the table.
        sticky={false}
        rows={paged.shown}
        rowId={(row) => row.id}
        rowLabel={debtorName}
        opens="debtor"
        activeRowId={open ?? undefined}
        detail={(row) =>
          !beside &&
          open === row.id && (
            <PlanDetail plan={row} inList onRevise={onRevise} refusal={refusals[row.id] ?? null} onRefusal={(text) => onRefusal(row.id, text)} />
          )
        }
        selection={
          groups && paged.shown.some(remindable)
            ? { selected: chosen, onChange: (ids) => setChosen(ids.filter((id) => paged.shown.some((row) => row.id === id && remindable(row)))) }
            : undefined
        }
        state={state}
        columns={[
          {
            key: 'debtor',
            label: 'Débiteur',
            render: (row) => (
              <BoutonLibre
                className={css.debtor}
                {...(beside
                  ? { 'aria-pressed': row.id === open }
                  : { 'aria-expanded': row.id === open, 'aria-controls': row.id === open ? `plan-${row.id}` : undefined })}
                onClick={() => onOpen(row.id === open ? null : row.id)}
              >
                {!beside && <Icone icon="chevron-right" size={16} />}
                <span className={layout.text}>
                  <span className={layout.strong}>{debtorName(row)}</span>
                  <span className={layout.hint}>
                    {companyName(row.creditor)} · <TexteIdentifiants text={row.identifier} />
                  </span>
                </span>
              </BoutonLibre>
            ),
          },
          {
            key: 'next',
            label: 'Échéance attendue',
            sortValue: (row) => awaited(row)?.date ?? '9999',
            render: (row) => <Awaited plan={row} today={today} />,
          },
          {
            key: 'left',
            label: 'Reste à percevoir',
            align: 'right',
            sortValue: (row) => (ended(row) ? 0 : row.total - paidAmount(row)),
            // Cancelled or expired: nothing is expected any more, the total only says how large the plan was.
            value: (row) => ({ text: ended(row) ? '—' : euros(row.total - paidAmount(row)), strong: true, sub: `sur ${euros(row.total)}` }),
          },
          {
            key: 'progress',
            label: 'Avancement',
            render: (row) => (
              <span className={layout.inline} style={{ flexWrap: 'nowrap' }}>
                <Progression
                  value={(paid(row) / row.installments.length) * 100}
                  tone="marine"
                  size="md"
                  label={`Avancement de ${debtorName(row)}`}
                  layout={{ width: 72 }}
                />
                <span className={`${layout.hint} ${css.count}`}>
                  {paid(row)} / {row.installments.length}
                </span>
              </span>
            ),
          },
          {
            key: 'state',
            label: 'État',
            // The bin of a plan never signed (22/12/2026), beside its state: no column of its own on a narrow screen.
            render: (row) => (
              <span className={css.state}>
                <Badge label={PLAN_STATE_LABELS[row.state]} tone={PLAN_TONE[row.state]} />
                {row.canDelete && (
                  <Bouton label={`Supprimer l’échéancier de ${debtorName(row)}`} icon="trash" iconOnly variant="ghost" size="sm" onPress={() => discard(row)} />
                )}
              </span>
            ),
          },
        ]}
      />
      {!state && (
        <Pagination
          total={paged.total}
          page={paged.current}
          size={size}
          unit="échéanciers"
          label="Pagination des échéanciers"
          onPage={setPage}
          onSize={setSize}
        />
      )}
      {picked.length > 0 && (
        <div role="region" aria-label="Actions groupées" data-dark className={layout.bulk}>
          <span>
            {picked.length} sélectionné{picked.length > 1 ? 's' : ''}
          </span>
          <Bouton variant="dark" size="sm" label="Envoyer un rappel" onPress={remindMany} />
          <Bouton variant="dark" size="sm" label="Tout désélectionner" onPress={() => setChosen([])} />
        </div>
      )}
    </>
  );
}

/** What is awaited and since when: the amount late over every installment missed, else the next installment. */
function Awaited({ plan, today }: { plan: PaymentPlan; today: string }) {
  const item = awaited(plan);
  if (!item)
    return (
      <span className={layout.text}>
        <span>—</span>
        {plan.endedOn && <span className={layout.hint}>Clos le {formatDate(plan.endedOn)}</span>}
      </span>
    );
  const late = overdue(plan, today);
  const amount = late.length ? late.reduce((sum, each) => sum + each.amount, 0) : item.amount;
  return (
    <span className={layout.text}>
      {/* The delay beside the date: two lines, as the other cells (27/12/2026). */}
      <span className={css.due}>
        {formatDate(item.date)}
        {/* The space is for a screen reader and for a copy. */}{' '}
        {late.length > 0 && <span className={`${layout.hint} ${css.late}`}>{daysSince(item.date, today)} j de retard</span>}
      </span>
      <span className={layout.hint}>
        {late.length > 1 ? `${late.length} échéances · ` : ''}
        {euros(amount)}
      </span>
    </span>
  );
}
