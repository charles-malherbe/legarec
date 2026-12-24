import { SENDING_REFUSALS } from '@legarec/contracts';
import { ApiError } from '../lib/client';
import { useUser } from '../lib/session';
import { useConfirm } from '../ui/feedback';
import { Button, Notice } from '../ui/kit';
import { mayOverride } from './cases/shared';

/** The API refused a message of the team: the cap of contacts of the debtor is reached. Nothing has left. */
export const isContactCap = (error: unknown) => error instanceof ApiError && error.status === 409 && error.code === 'CONTACT_CAP';

interface Props {
  what: 'Ce SMS' | 'Cet e-mail';
  details: { k: string; v: string }[];
  onOverride: (reason: string) => Promise<unknown>;
}
/** Said where the message was written. The manager or the Director may send it all the same, with a reason kept with it. */
export function ContactCap({ what, details, onOverride }: Props) {
  const confirm = useConfirm();
  const may = mayOverride(useUser().role);
  const override = () =>
    confirm({
      title: 'Déroger au plafond de contacts ?',
      tone: 'danger',
      body: `Le plafond de contacts de ce débiteur est atteint. ${what} part malgré tout ; la dérogation est notée dans l’historique du dossier et dans le journal d’audit.`,
      confirmLabel: 'Envoyer en dérogation',
      details,
      reasonLabel: 'Motif de la dérogation',
      reasonPlaceholder: 'Ex. : le débiteur a demandé ce message par téléphone…',
      reasonHelp: 'Obligatoire, 10 caractères au moins · conservé avec le message',
      reasonMinLength: 10,
      onConfirm: onOverride,
    });
  return (
    <>
      <Notice
        tone="warning"
        title="Plafond de contacts atteint"
        text={`Rien n’est parti : ${SENDING_REFUSALS.CONTACT_CAP}. Une réponse à un message reçu depuis moins de 7 jours n’est pas concernée.${may ? '' : ' Le Responsable du recouvrement peut l’envoyer en dérogation.'}`}
      />
      {may && <Button look="secondary" label="Déroger au plafond" onPress={override} />}
    </>
  );
}
