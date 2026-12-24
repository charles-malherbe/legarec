import { companyName, formatCents, type LitigationCase } from '@legarec/contracts';
import { useChange } from '../../lib/data';
import { explained } from '../../lib/refusals';
import { useConfirm, useToast } from '../../ui/feedback';
import { nextStage, OUTCOMES, outcomeOf, REFUSALS, stageLabel, summaryOf } from './procedure';

/** What moves a procedure: never undone, so always confirmed with its summary. */
export function useProcedure() {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const post = (path: string, body: object) => explained(change(path, { body }), (reason) => `Rien n’a été enregistré : ${reason}.`, REFUSALS);
  const advance = (item: LitigationCase) => {
    const next = nextStage(item);
    if (!next) return;
    confirm({
      title: `Passer à l’étape « ${next.label} » ?`,
      body: `Cette étape peut engager des frais de procédure et sera visible par ${companyName(item.creditor)} dans son espace. Elle ne peut pas être annulée.`,
      confirmLabel: 'Confirmer l’étape',
      details: [...summaryOf(item), { k: 'Étape actuelle', v: stageLabel(item.stage) }, { k: 'Nouvelle étape', v: next.label }],
      onConfirm: async () => {
        await post(`/litigation/${item.id}/stage`, { stage: next.code, version: item.version });
        toast({ message: `Étape enregistrée : ${next.label}.` });
      },
    });
  };
  const close = (item: LitigationCase) => {
    const outcome = outcomeOf(item);
    confirm({
      tone: 'danger',
      title: 'Clore la procédure ?',
      body: `${
        outcome === 'SETTLED'
          ? 'Plus rien n’est dû : le dossier est clos comme soldé.'
          : `Il reste ${formatCents(item.balance)} à payer : le dossier est clos comme irrécouvrable.`
      } ${companyName(item.creditor)} le verra dans son espace. La clôture ne peut pas être annulée.`,
      confirmLabel: 'Clore la procédure',
      details: [...summaryOf(item), { k: 'Reste dû', v: formatCents(item.balance) }, { k: 'Issue', v: OUTCOMES[outcome] }],
      onConfirm: async () => {
        await post(`/litigation/${item.id}/stage`, { stage: 'CLOSED', expectedOutcome: outcome, version: item.version });
        toast({ message: `Procédure close : ${OUTCOMES[outcome].toLowerCase()}.` });
      },
    });
  };
  const consent = (item: LitigationCase) =>
    confirm({
      title: 'Noter l’accord du créancier ?',
      body: `Le mandat de ${companyName(item.creditor)} exige son accord écrit avant toute étape qui engage des frais. Une fois noté, l’accord ne peut plus être retiré ; votre nom et la date sont conservés.`,
      confirmLabel: 'Noter l’accord',
      details: summaryOf(item),
      check: { label: 'Accord écrit du créancier reçu', required: true },
      onConfirm: async () => {
        await post(`/litigation/${item.id}/consent`, { version: item.version });
        toast({ message: 'Accord du créancier noté.' });
      },
    });
  return { advance, close, consent };
}
