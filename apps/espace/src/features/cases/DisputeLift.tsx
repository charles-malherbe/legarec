import { companyName, DISPUTE_LIFT_REASONS, fullName, type CaseDetail, type DisputeLiftReason, caseLabel } from '@legarec/contracts';
import { Bouton, Carte, Champ, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useChange } from '../../app/data';

const REASONS = DISPUTE_LIFT_REASONS.map((value) => ({ value, label: value }));

/**
 * « Lever la contestation » (question 305, 07/12/2026): whoever acts on a case in dispute gives it back to the amicable collection,
 * with a reason of the list. The case goes back to « En relance », the history says « Contestation levée » with the reason, and
 * the reminders resume by the scenario. A litigation is not lifted here.
 */
export function DisputeLift({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [reason, setReason] = useState<DisputeLiftReason>(DISPUTE_LIFT_REASONS[0]);
  const lift = () =>
    confirm({
      title: 'Lever la contestation ?',
      body: 'Le dossier revient « En relance » : les relances, les rappels d’échéance et les liens de paiement reprennent selon le scénario. La levée et son motif sont ajoutés à l’historique du dossier.',
      confirmLabel: 'Lever la contestation',
      details: [
        { k: 'Dossier', v: `${data.isIndividual ? fullName(data.name) : companyName(data.name)} · ${caseLabel(data.identifier, data.reference)}` },
        { k: 'Motif', v: reason },
        { k: 'Nouveau statut', v: 'En relance' },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/dispute/lift`, { body: { reason } });
        toast({ message: 'Contestation levée : le dossier est de nouveau en relance.' });
        onClose();
      },
    });
  return (
    <Carte title="Lever la contestation" actionLabel="Fermer" onAction={onClose}>
      <div className={layout.stack}>
        <Champ
          label="Motif"
          type="select"
          value={reason}
          options={REASONS}
          onChange={(next) => setReason(DISPUTE_LIFT_REASONS.find((item) => item === next) ?? DISPUTE_LIFT_REASONS[0])}
        />
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton label="Lever la contestation" onPress={lift} />
        </div>
      </div>
    </Carte>
  );
}
