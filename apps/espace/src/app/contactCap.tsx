import { SENDING_REFUSALS } from '@legarec/contracts';
import { Alerte, useConfirm } from '@legarec/ui';
import { ApiError } from './api';
import { useCurrentUser } from './session';

/** Who may send beyond the cap of contacts, with a reason (question 214): the API and PostgreSQL ask it again. */
const OVERRIDERS = new Set(['COLLECTION_MANAGER', 'DIRECTOR']);

/** The API refused a message of the team: the cap of contacts of the debtor is reached (question 241). Nothing has left. */
export const isContactCap = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && (error.body as { code?: unknown } | null)?.code === 'CONTACT_CAP';

/**
 * Said where the message was written, once the API has refused it. The manager or the Director may send it all the same,
 * with a reason kept with the message; an answer to the debtor within 7 days is never refused.
 */
export function PlafondAtteint({
  what,
  details,
  onOverride,
  onDismiss,
}: {
  what: 'Ce SMS' | 'Cet e-mail';
  details: { k: string; v: string }[];
  onOverride: (reason: string) => Promise<unknown>;
  onDismiss: () => void;
}) {
  const user = useCurrentUser();
  const confirm = useConfirm();
  const may = OVERRIDERS.has(user.role);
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
      onConfirm: async (reason) => {
        await onOverride(reason.trim());
        onDismiss();
      },
    });
  return (
    <Alerte
      tone="warning"
      title="Plafond de contacts atteint"
      text={`Rien n’est parti : ${SENDING_REFUSALS.CONTACT_CAP}. Une réponse à un message reçu depuis moins de 7 jours n’est pas concernée.${may ? '' : ' Le Responsable du recouvrement peut l’envoyer en dérogation.'}`}
      {...(may ? { actionLabel: 'Déroger au plafond', onAction: override } : {})}
      onDismiss={onDismiss}
    />
  );
}
