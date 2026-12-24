import {
  companyName,
  formatCents,
  formatDate,
  formatExact,
  fullName,
  OPEN_PLAN_STATES,
  PLAN_STATE_LABELS,
  planNotice,
  planSignatureProof,
  sendingOutcome,
  todayInParis,
  type PaymentPlan,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, Progression, useConfirm, useToast, type Tone } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import { refusalOf } from '../cases/ReminderForm';
import css from './Plans.module.css';

/** A private person by « Marie DUBREUIL », a company by its name, never all in capitals. */
export const debtorName = (item: Pick<PaymentPlan, 'debtor' | 'identifier'>) =>
  item.identifier === 'Particulier' ? fullName(item.debtor) : companyName(item.debtor);

export const PLAN_TONE: Record<PaymentPlan['state'], Tone> = {
  ON_TRACK: 'success',
  DEFAULT: 'danger',
  PENDING_MANAGER: 'warning',
  WAITING_CREDITOR: 'info',
  WAITING_DEBTOR: 'info',
  DONE: 'neutral',
  CANCELLED: 'neutral',
  EXPIRED: 'warning',
};
export const METHOD = { CHEQUE: 'Chèque', TRANSFER: 'Virement' } as const;
export const isOpen = (plan: PaymentPlan) => OPEN_PLAN_STATES.includes(plan.state);
export const paid = (plan: PaymentPlan) => plan.installments.filter((item) => item.state === 'PAID').length;
export const missed = (plan: PaymentPlan) => plan.installments.filter((item) => item.state === 'MISSED').length;
export const next = (plan: PaymentPlan) => plan.installments.find((item) => item.state === 'UPCOMING');
/** What the debtor has paid of the plan, in cents (20/12/2026). */
export const paidAmount = (plan: PaymentPlan) => plan.installments.filter((item) => item.state === 'PAID').reduce((sum, item) => sum + item.amount, 0);
/** The installments not paid whose date has passed, of a plan that runs: what the debtor should have paid already. */
export const overdue = (plan: PaymentPlan, today: string) =>
  plan.state === 'ON_TRACK' || plan.state === 'DEFAULT' ? plan.installments.filter((item) => item.state !== 'PAID' && item.date < today) : [];
/** The state of an installment as its badge says it: one still to come whose date has passed is « En retard ». */
export const installmentBadge = (item: PaymentPlan['installments'][number], today: string): { label: string; tone: Tone } =>
  item.state === 'PAID'
    ? { label: 'Payée', tone: 'success' }
    : item.state === 'MISSED'
      ? { label: 'Impayée', tone: 'danger' }
      : item.date < today
        ? { label: 'En retard', tone: 'warning' }
        : { label: 'À venir', tone: 'neutral' };

/** A plan whose next installment may be recalled: acted on, with one to come, not waiting for an answer. */
export const remindable = (plan: PaymentPlan) => plan.canAct && Boolean(next(plan)) && (plan.state === 'ON_TRACK' || plan.state === 'DEFAULT');

/**
 * « Supprimer » a plan never signed (19/12/2026), always confirmed: from its detail, and from the list since 22/12/2026. It
 * leaves the list; the history keeps that it existed.
 */
export function useDiscardPlan() {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  return (plan: PaymentPlan) =>
    confirm({
      tone: 'danger',
      title: `Supprimer l’échéancier de ${debtorName(plan)} ?`,
      body: `Ce plan n’a jamais été signé : il est effacé avec ses échéances${isOpen(plan) ? ', et le débiteur ne peut plus le signer' : ''}. L’historique du dossier et le journal d’audit gardent la trace de sa suppression.${isOpen(plan) ? ' Les relances continuent selon le scénario du créancier.' : ''}`,
      confirmLabel: 'Supprimer l’échéancier',
      details: [
        { k: 'Débiteur', v: debtorName(plan) },
        { k: 'Créancier', v: companyName(plan.creditor) },
        { k: 'Plan', v: `${formatExact(plan.total)} en ${plan.installments.length} mensualités` },
        { k: 'État', v: PLAN_STATE_LABELS[plan.state] },
      ],
      onConfirm: async () => {
        await change(`/payment-plans/${plan.id}/deletion`, { body: { version: plan.version } });
        toast({ message: `Échéancier de ${debtorName(plan)} supprimé.` });
      },
    });
}

interface PlanProps {
  plan: PaymentPlan;
  onRevise: (plan: PaymentPlan) => void;
  /** Échéanciers keeps the reason of each plan while another one is shown. */
  refusal?: string | null;
  onRefusal?: (text: string | null) => void;
}

/** One plan in a card of its own: in the tab « Échéancier » of the debtor (21/12/2026), and under the calendar. */
export function PlanCard({ title, ...props }: PlanProps & { title?: string }) {
  const { plan } = props;
  return (
    <Carte
      title={title ?? debtorName(plan)}
      description={`${companyName(plan.creditor)} · ${formatExact(plan.total)} en ${plan.installments.length} mensualités`}
    >
      <PlanDetail {...props} />
    </Carte>
  );
}

/**
 * Where a plan stands and its installments (20/12/2026), with what can be done on it. « Modifier le plan » opens the window
 * of the simulator. `inList`: under its row in Échéanciers (22/12/2026), which already says its state and its progress.
 */
export function PlanDetail({ plan, onRevise, refusal: kept, onRefusal, inList }: PlanProps & { inList?: boolean }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const today = todayInParis();
  /** Why the API refused the reminder (409): said under the buttons, until the next sending. */
  const [own, setOwn] = useState<string | null>(null);
  const refusal = onRefusal ? (kept ?? null) : own;
  const setRefusal = onRefusal ?? setOwn;
  const remind = (plan: PaymentPlan, due: NonNullable<ReturnType<typeof next>>) =>
    confirm({
      title: `Envoyer un rappel à ${debtorName(plan)} ?`,
      body: 'Un e-mail rappelle la prochaine échéance à l’adresse principale du dossier, avec le lien de l’espace paiement.',
      confirmLabel: 'Envoyer le rappel',
      details: [
        { k: 'Débiteur', v: debtorName(plan) },
        { k: 'Plan', v: companyName(plan.creditor) },
        { k: 'Échéance', v: `${due.number}/${plan.installments.length} · ${formatDate(due.date)} · ${formatCents(due.amount)}` },
      ],
      onConfirm: async () => {
        setRefusal(null);
        try {
          await change(`/payment-plans/${plan.id}/reminder`, { body: { number: due.number, amount: due.amount } });
        } catch (error) {
          // Refused by a rule (409): nothing has left, and the reason stays under the buttons; any other failure, as before.
          const reason = refusalOf(error);
          if (!reason) throw error;
          setRefusal(reason.text);
          return;
        }
        toast({ message: `Rappel de l’échéance envoyé à ${debtorName(plan)} par e-mail.` });
      },
    });

  /**
   * « Prévenir le débiteur » (24/12/2026), while the plan waits for its signature: the e-mail that opens the debtor space,
   * where it is read and signed. Sent from Rédiger un courrier until then.
   */
  const notify = (plan: PaymentPlan) =>
    confirm({
      title: `Prévenir ${debtorName(plan)} ?`,
      body: 'Un e-mail part à l’adresse principale du dossier. Son bouton ouvre l’espace paiement, où l’échéancier se lit et se signe.',
      confirmLabel: 'Envoyer l’e-mail',
      details: [
        { k: 'Débiteur', v: debtorName(plan) },
        { k: 'Plan', v: `${formatExact(plan.total)} en ${plan.installments.length} mensualités` },
        ...(plan.expiresOn ? [{ k: 'À signer avant le', v: formatDate(plan.expiresOn) }] : []),
      ],
      onConfirm: async () => {
        setRefusal(null);
        try {
          await change('/documents/compose', { body: planNotice(plan.caseId), schema: sendingOutcome });
        } catch (error) {
          const reason = refusalOf(error);
          if (!reason) throw error;
          setRefusal(reason.text);
          return;
        }
        toast({ message: `E-mail envoyé à ${debtorName(plan)} : l’échéancier est à signer dans son espace.` });
      },
    });

  /** « Annuler le plan » (17/12/2026): a reason, kept with the plan and in its history; the reminders resume. */
  const cancel = (plan: PaymentPlan) =>
    confirm({
      tone: 'danger',
      title: `Annuler l’échéancier de ${debtorName(plan)} ?`,
      body: 'Le plan est clos et les échéances restantes ne sont plus attendues. Les relances reprennent selon le scénario du créancier ; le créancier voit l’annulation dans son espace.',
      confirmLabel: 'Annuler le plan',
      reasonLabel: 'Motif de l’annulation',
      reasonPlaceholder: 'Ex. : paiement intégral reçu autrement, accord rompu par le débiteur…',
      details: [
        { k: 'Débiteur', v: debtorName(plan) },
        { k: 'Créancier', v: companyName(plan.creditor) },
        { k: 'Plan', v: `${formatExact(plan.total)} en ${plan.installments.length} mensualités · ${paid(plan)} payée${paid(plan) > 1 ? 's' : ''}` },
        { k: 'État', v: PLAN_STATE_LABELS[plan.state] },
      ],
      onConfirm: async (reason) => {
        await change(`/payment-plans/${plan.id}/cancellation`, { body: { reason, version: plan.version } });
        toast({ message: `Échéancier de ${debtorName(plan)} annulé, les relances reprennent.` });
      },
    });

  const discard = useDiscardPlan();
  const left = plan.total - paidAmount(plan);
  const sums = (
    <dl className={css.sums}>
      <div>
        <dt>Payé</dt>
        <dd className={layout.num}>{formatCents(paidAmount(plan), { decimals: 'never' })}</dd>
      </div>
      <div>
        <dt>Reste</dt>
        <dd className={layout.num}>{formatCents(left, { decimals: 'never' })}</dd>
      </div>
      {/* The row says it already, with how late it is. */}
      {!inList && (
        <div>
          <dt>Prochaine</dt>
          <dd>{next(plan) ? formatDate(next(plan)!.date) : '—'}</dd>
        </div>
      )}
      <div>
        <dt>Mode</dt>
        <dd>{METHOD[plan.method]}</dd>
      </div>
    </dl>
  );
  const about = (
    <div className={layout.stack}>
      {/* Where the plan stands, before its installments (20/12/2026, « Améliorer page échéancier »). */}
      <div className={css.summary}>
        {!inList && <Badge label={PLAN_STATE_LABELS[plan.state]} tone={PLAN_TONE[plan.state]} />}
        {sums}
        {!inList && (
          <Progression
            value={(paidAmount(plan) / (plan.total || 1)) * 100}
            tone="marine"
            size="md"
            label={`${paid(plan)} mensualités payées sur ${plan.installments.length}`}
          />
        )}
      </div>
      <PlanFacts plan={plan} />
      {plan.signature && <SignatureLine key={plan.id} planId={plan.id} signature={plan.signature} />}
    </div>
  );
  const installments = (
    <ol className={css.installments} aria-label="Mensualités">
      {plan.installments.map((item) => {
        const badge = installmentBadge(item, today);
        return (
          <li key={item.number} data-state={item.state}>
            <span aria-hidden className={layout.step} data-state={item.state === 'PAID' ? 'DONE' : undefined}>
              {item.number}
            </span>
            <span className={layout.grow}>{formatDate(item.date)}</span>
            <strong className={layout.num}>{formatExact(item.amount)}</strong>
            <Badge label={badge.label} tone={badge.tone} />
          </li>
        );
      })}
    </ol>
  );
  const actions = (
    <>
      {plan.canAct && isOpen(plan) && (
        <>
          {plan.state === 'WAITING_DEBTOR' ? (
            <Bouton variant="secondary" label="Prévenir le débiteur" onPress={() => notify(plan)} />
          ) : (
            <Bouton
              variant="secondary"
              label="Envoyer un rappel"
              disabled={!remindable(plan)}
              title={next(plan) ? undefined : 'Aucune échéance à venir'}
              onPress={() => {
                const due = next(plan);
                if (due) remind(plan, due);
              }}
            />
          )}
          <Bouton variant="secondary" label="Modifier le plan" onPress={() => onRevise(plan)} />
          {!plan.canDelete && <Bouton variant="danger-outline" label="Annuler le plan" onPress={() => cancel(plan)} />}
        </>
      )}
      {/* Never signed, open or ended. */}
      {plan.canDelete && <Bouton variant="danger-outline" label="Supprimer l’échéancier" onPress={() => discard(plan)} />}
    </>
  );
  const refused = refusal && (
    <Alerte tone="danger" compact text={`${plan.state === 'WAITING_DEBTOR' ? 'L’e-mail' : 'Le rappel'} n’est pas parti : ${refusal}.`} />
  );
  if (inList)
    return (
      <section id={`plan-${plan.id}`} aria-label={`Détail de l’échéancier de ${debtorName(plan)}`} className={css.detail}>
        <div className={css.columns}>
          {about}
          {installments}
        </div>
        <div className={layout.inline}>
          {actions}
          <Bouton variant="ghost" label="Voir le débiteur" href={`/debiteurs/${plan.caseId}`} />
        </div>
        {refused}
      </section>
    );
  return (
    <div className={layout.stack}>
      {about}
      {installments}
      {(plan.canDelete || (plan.canAct && isOpen(plan))) && <div className={layout.inline}>{actions}</div>}
      {refused}
    </div>
  );
}

/** What a plan says of its life (17/12/2026): the version it replaced, its expiry before signature, its end. */
function PlanFacts({ plan }: { plan: PaymentPlan }) {
  const lines = [
    plan.officer ? `Gestionnaire : ${plan.officer}` : 'Sans gestionnaire',
    plan.replacesOn ? `Remplace l’échéancier du ${formatDate(plan.replacesOn)}` : null,
    plan.state === 'WAITING_DEBTOR' && plan.expiresOn ? `Expire le ${formatDate(plan.expiresOn)} s’il n’est pas signé` : null,
    plan.endedOn
      ? `${{ DONE: 'Terminé', CANCELLED: 'Annulé', EXPIRED: 'Expiré sans signature' }[plan.state as 'DONE' | 'CANCELLED' | 'EXPIRED'] ?? 'Clos'} le ${formatDate(plan.endedOn)}`
      : null,
    plan.cancelReason ? `Motif : ${plan.cancelReason}` : null,
  ].filter((line): line is string => line !== null);
  return (
    <ul className={layout.hint} style={{ margin: 0, paddingLeft: 0, listStyle: 'none' }}>
      {lines.map((line) => (
        <li key={line} style={{ overflowWrap: 'anywhere' }}>
          {line}
        </li>
      ))}
    </ul>
  );
}

/** « 28/09/2026 à 10:42:17 », at Paris. */
const signedText = (iso: string) =>
  `${formatDate(iso.slice(0, 10))} à ${new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(iso))}`;

/**
 * Signed by its debtor (question 449): who, when, by which code; « Vérifier la signature » asks the API to compute again
 * the seal of the facts kept and the fingerprint of the PDF read.
 */
function SignatureLine({ planId, signature }: { planId: string; signature: NonNullable<PaymentPlan['signature']> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={layout.stack}>
      <p className={layout.hint}>
        Signé le {signedText(signature.signedAt)} par {signature.signer} · code par {signature.channel === 'SMS' ? 'SMS' : 'e-mail'}
      </p>
      {open ? (
        <SignatureProof planId={planId} />
      ) : (
        <div className={layout.inline}>
          <Bouton variant="secondary" size="sm" label="Vérifier la signature" onPress={() => setOpen(true)} />
        </div>
      )}
    </div>
  );
}

function SignatureProof({ planId }: { planId: string }) {
  const { data, error, isPending } = useApi(planSignatureProof, `/payment-plans/${encodeURIComponent(planId)}/signature`);
  if (isPending) return <p role="status">Vérification en cours…</p>;
  if (error || !data) return <Alerte tone="danger" compact text="La preuve de signature n’a pas pu être lue. Réessayez dans quelques instants." />;
  const valid = data.sealValid && data.documentValid;
  return (
    <div className={layout.stack}>
      <Alerte
        tone={valid ? 'success' : 'danger'}
        compact
        text={
          valid
            ? 'Signature vérifiée : le sceau correspond aux informations conservées et le PDF signé est intact.'
            : `Signature à contrôler : ${data.sealValid ? '' : 'le sceau ne correspond plus aux informations conservées. '}${data.documentValid ? '' : 'Le PDF lu ne correspond plus à son empreinte.'}`.trim()
        }
      />
      <dl className={layout.list}>
        {[
          ['Signataire', data.signer],
          ['Date et heure', signedText(data.signedAt)],
          ['Code reçu', `${data.channel === 'SMS' ? 'Par SMS' : 'Par e-mail'} au ${data.destination}`],
          ['Adresse IP', data.ip ?? 'Non relevée'],
          ['Navigateur', data.userAgent || 'Non relevé'],
          ['Engagement coché', `« ${data.consentText} » (version du ${formatDate(data.consentVersion)})`],
          ['Empreinte du PDF lu', data.documentSha256],
          ['Sceau', data.seal],
        ].map(([label, value]) => (
          <div key={label} style={{ padding: 'var(--sp-1) 0' }}>
            <dt className={layout.hint}>{label}</dt>
            <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
