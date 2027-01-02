import { companyName, fullName, HOLD_REASONS, type CaseDetail, type HoldReason, caseLabel } from '@legarec/contracts';
import { Alerte, Bouton, Champ, FenetreModale, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useChange } from '../../app/data';

const REASONS = HOLD_REASONS.map((value) => ({ value, label: value }));
const caseOf = (data: CaseDetail) => `${data.isIndividual ? fullName(data.name) : companyName(data.name)} · ${caseLabel(data.identifier, data.reference)}`;
/** The statuses a case is held from: a dispute of the whole case, a litigation, a procedure or a closed case holds it already. */
export const canHold = (data: CaseDetail) =>
  data.canAct &&
  (['NEW', 'OVERDUE', 'REMINDER', 'FORMAL_NOTICE', 'PROMISE', 'PLAN', 'UNREACHABLE'].includes(data.status) || (data.status === 'DISPUTE' && !data.disputeHeld));

/** « Suspendre à la demande du créancier » (21/12/2026): the reminders wait until « Reprendre le recouvrement ». */
export function CaseHold({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [reason, setReason] = useState<HoldReason>(HOLD_REASONS[0]);
  const hold = () =>
    confirm({
      title: 'Suspendre ce dossier ?',
      body: 'Les relances, les rappels d’échéance, les liens de paiement et les campagnes d’appels s’arrêtent jusqu’à la reprise. La suspension et son motif sont ajoutés à l’historique du dossier, et le créancier voit «\u00a0Suspendu\u00a0» dans son espace.',
      confirmLabel: 'Suspendre le dossier',
      details: [
        { k: 'Dossier', v: caseOf(data) },
        { k: 'Créancier', v: companyName(data.creditor) },
        { k: 'Motif', v: reason },
        { k: 'Nouveau statut', v: 'Suspendu' },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/hold`, { body: { reason } });
        toast({ message: 'Dossier suspendu à la demande du créancier.' });
        onClose();
      },
    });
  return (
    <FenetreModale open size="form" icon="clock" title="Suspendre à la demande du créancier" onClose={onClose}>
      <div className={layout.stack}>
        <Champ
          label="Motif"
          type="select"
          value={reason}
          options={REASONS}
          onChange={(next) => setReason(HOLD_REASONS.find((item) => item === next) ?? HOLD_REASONS[0])}
        />
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton label="Suspendre le dossier" onPress={hold} />
        </div>
      </div>
    </FenetreModale>
  );
}

/** What holds the collection of the case, above its page: held for the creditor, or a debtor nobody reaches any more. */
export function HoldAlert({ data }: { data: CaseDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  if (data.status === 'UNREACHABLE')
    return (
      <Alerte
        tone="warning"
        title="Débiteur injoignable"
        text="Aucun numéro, aucune adresse e-mail ni adresse postale valide. Ajoutez un contact ou corrigez l’adresse : le dossier retrouve aussitôt son statut."
      />
    );
  if (data.status !== 'ON_HOLD') return null;
  const resume = () =>
    confirm({
      title: 'Reprendre le recouvrement ?',
      body: 'Le dossier retrouve le statut qu’il avait avant la suspension : les relances reprennent selon le scénario.',
      confirmLabel: 'Reprendre le recouvrement',
      details: [
        { k: 'Dossier', v: caseOf(data) },
        { k: 'Créancier', v: companyName(data.creditor) },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/hold/lift`);
        toast({ message: 'Recouvrement repris.' });
      },
    });
  return (
    <Alerte
      tone="warning"
      title="Dossier suspendu à la demande du créancier"
      text="Les relances, les rappels d’échéance, les liens de paiement et les campagnes d’appels sont arrêtés jusqu’à la reprise."
      actionLabel={data.canAct ? 'Reprendre le recouvrement' : undefined}
      onAction={resume}
    />
  );
}
