import { companyName, formatCents, formatDate, formatExact, PLAN_STATE_LABELS, planNotice, sendingOutcome, type PaymentPlan } from '@legarec/contracts';
import { useChange } from '../../lib/data';
import { explained } from '../../lib/refusals';
import { useConfirm, useToast } from '../../ui/feedback';
import { isOpen, nameOf, next, paid } from './plans';

/** What can be done on a plan, each confirmed with its summary. A plan is changed in PlanSheet. */
export function usePlanActions() {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();

  const remind = (plan: PaymentPlan) => {
    const due = next(plan);
    if (!due) return;
    confirm({
      title: `Envoyer un rappel à ${nameOf(plan)} ?`,
      body: 'Un e-mail rappelle la prochaine échéance à l’adresse principale du dossier, avec le lien de l’espace paiement.',
      confirmLabel: 'Envoyer le rappel',
      details: [
        { k: 'Débiteur', v: nameOf(plan) },
        { k: 'Plan', v: companyName(plan.creditor) },
        { k: 'Échéance', v: `${due.number}/${plan.installments.length} · ${formatDate(due.date)} · ${formatCents(due.amount)}` },
      ],
      onConfirm: async () => {
        const sent = change(`/payment-plans/${plan.id}/reminder`, { body: { number: due.number, amount: due.amount } });
        await explained(sent, (reason) => `Le rappel n’est pas parti : ${reason}.`);
        toast({ message: `Rappel de l’échéance envoyé à ${nameOf(plan)} par e-mail.` });
      },
    });
  };
  /** The plan waits for its signature (24/12/2026): the e-mail that opens the debtor space, where it is read and signed. */
  const notify = (plan: PaymentPlan) =>
    confirm({
      title: `Prévenir ${nameOf(plan)} ?`,
      body: 'Un e-mail part à l’adresse principale du dossier. Son bouton ouvre l’espace paiement, où l’échéancier se lit et se signe.',
      confirmLabel: 'Envoyer l’e-mail',
      details: [
        { k: 'Débiteur', v: nameOf(plan) },
        { k: 'Plan', v: `${formatExact(plan.total)} en ${plan.installments.length} mensualités` },
      ],
      onConfirm: async () => {
        await explained(
          change('/documents/compose', { body: planNotice(plan.caseId), schema: sendingOutcome }),
          (reason) => `L’e-mail n’est pas parti : ${reason}.`,
        );
        toast({ message: `${nameOf(plan)} est prévenu par e-mail de son échéancier à signer.` });
      },
    });
  const cancel = (plan: PaymentPlan) =>
    confirm({
      tone: 'danger',
      title: `Annuler l’échéancier de ${nameOf(plan)} ?`,
      body: 'Le plan est clos et les échéances restantes ne sont plus attendues. Les relances reprennent selon le scénario du créancier ; le créancier voit l’annulation dans son espace.',
      confirmLabel: 'Annuler le plan',
      cancelLabel: 'Garder le plan',
      reasonLabel: 'Motif de l’annulation',
      reasonPlaceholder: 'Ex. : paiement intégral reçu autrement, accord rompu par le débiteur…',
      details: [
        { k: 'Débiteur', v: nameOf(plan) },
        { k: 'Créancier', v: companyName(plan.creditor) },
        { k: 'Plan', v: `${formatExact(plan.total)} en ${plan.installments.length} mensualités · ${paid(plan)} payée${paid(plan) > 1 ? 's' : ''}` },
        { k: 'État', v: PLAN_STATE_LABELS[plan.state] },
      ],
      onConfirm: async (reason) => {
        await change(`/payment-plans/${plan.id}/cancellation`, { body: { reason, version: plan.version } });
        toast({ message: `Échéancier de ${nameOf(plan)} annulé, les relances reprennent.` });
      },
    });
  /** A plan never signed: it leaves the list, the history keeps that it existed. */
  const discard = (plan: PaymentPlan, onDone?: () => void) =>
    confirm({
      tone: 'danger',
      title: `Supprimer l’échéancier de ${nameOf(plan)} ?`,
      body: `Ce plan n’a jamais été signé : il est effacé avec ses échéances${isOpen(plan) ? ', et le débiteur ne peut plus le signer' : ''}. L’historique du dossier et le journal d’audit gardent la trace de sa suppression.${isOpen(plan) ? ' Les relances continuent selon le scénario du créancier.' : ''}`,
      confirmLabel: 'Supprimer l’échéancier',
      cancelLabel: 'Garder l’échéancier',
      details: [
        { k: 'Débiteur', v: nameOf(plan) },
        { k: 'Créancier', v: companyName(plan.creditor) },
        { k: 'Plan', v: `${formatExact(plan.total)} en ${plan.installments.length} mensualités` },
        { k: 'État', v: PLAN_STATE_LABELS[plan.state] },
      ],
      onConfirm: async () => {
        await change(`/payment-plans/${plan.id}/deletion`, { body: { version: plan.version } });
        onDone?.();
        toast({ message: `Échéancier de ${nameOf(plan)} supprimé.` });
      },
    });
  return { remind, notify, cancel, discard };
}
