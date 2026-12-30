import { reminderEmail, SENDING_REFUSALS, type ReminderEmail, type ReminderTemplate } from '@legarec/contracts';
import { Alerte, Bouton, EtatListe, FenetreModale } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../app/api';
import { framedEmail } from '../templates/framed';
import templates from '../templates/Templates.module.css';

/** `recipient`: an address of the case; without it, its main one. */
export interface ReminderEmailAsked {
  template: ReminderTemplate;
  caseId: string;
  recipient?: string;
}

/**
 * The e-mail of a reminder as this debtor would receive it (30/12/2026), written by the API with the figures of the case;
 * null while none is chosen. The address is in the body, never in the URL.
 */
export const useReminderEmail = (asked: ReminderEmailAsked | null) =>
  useQuery({
    queryKey: ['reminder-email', asked],
    queryFn: () => api(reminderEmail, '/documents/compose/email', { method: 'POST', body: asked }),
    enabled: asked !== null,
    // It names a debtor: not kept long.
    gcTime: 60_000,
    retry: false,
  });
type Query = ReturnType<typeof useReminderEmail>;

const refusalText = (refusal: NonNullable<ReminderEmail['refusal']>) =>
  refusal === 'UNREADABLE_MESSAGE'
    ? 'Cet e-mail ne peut pas être écrit : une valeur demandée par le modèle manque dans le dossier.'
    : `Cet e-mail ne peut pas partir : ${SENDING_REFUSALS[refusal]}.`;

/** The message in its frame, its subject above. */
export function ReminderEmailView({ email, name }: { email: Query; name: string }) {
  const { data, error, refetch } = email;
  if (error)
    return (
      <EtatListe kind="error" title="Aperçu indisponible" text="L’e-mail n’a pas pu être affiché. L’envoi reste possible." onAction={() => void refetch()} />
    );
  if (!data) return <EtatListe kind="loading" />;
  if (data.html === null) return <Alerte tone="warning" compact text={data.refusal ? refusalText(data.refusal) : 'Aucun aperçu pour cet e-mail.'} />;
  return (
    <div className={layout.stack}>
      <dl className={templates.headers}>
        <dt>Objet</dt>
        <dd>{data.subject}</dd>
      </dl>
      <iframe title={`E-mail de relance à ${name}`} sandbox="" className={templates.mail} srcDoc={framedEmail(data.html)} />
      <p className={layout.hint}>Le code de paiement du débiteur est masqué ici ; il n’est écrit que dans l’e-mail envoyé.</p>
    </div>
  );
}

/** In the form of a reminder: the subject the debtor will read, and the whole message in a window. */
export function ReminderEmailLine({ email, name }: { email: Query; name: string }) {
  const [open, setOpen] = useState(false);
  const { data } = email;
  return (
    <div className={layout.between}>
      <span className={layout.text}>
        <span className={layout.hint}>Objet de l’e-mail</span>
        <strong>{data ? (data.subject ?? 'Aucun e-mail pour ce choix') : email.error ? 'Objet indisponible' : '…'}</strong>
      </span>
      <Bouton variant="secondary" size="sm" icon="eye" label="Aperçu de l’e-mail" onPress={() => setOpen(true)} />
      <FenetreModale open={open} icon="mail" title="Aperçu de l’e-mail" description={`Tel que ${name} le recevra`} onClose={() => setOpen(false)}>
        <ReminderEmailView email={email} name={name} />
      </FenetreModale>
    </div>
  );
}
