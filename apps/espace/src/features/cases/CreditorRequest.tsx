import {
  companyName,
  CREDITOR_REQUEST_TOPICS,
  creditorRequestBody,
  creditorRequestTopic,
  emailText,
  fullName,
  type CaseDetail,
  type CreditorRequestTopic,
} from '@legarec/contracts';
import { Alerte, Bouton, Carte, Champ, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';

const TOPICS = creditorRequestTopic.options.map((value) => ({ value, label: CREDITOR_REQUEST_TOPICS[value] }));
/** Why nothing has left, in the words of the screen; null for any other failure. */
const REFUSALS: Record<string, string> = {
  NO_MAILBOX: 'vous n’avez pas encore de boîte e-mail OVH prête : le Directeur la crée dans Paramètres techniques',
  NO_CREDITOR_CONTACT: 'le créancier n’a aucun contact enregistré sur sa fiche',
  CHANGED: 'le contact principal du créancier a changé : rouvrez le dossier',
  CASE_CLOSED: 'le dossier est clos',
  QUOTA: 'le nombre de messages de l’heure est atteint pour votre boîte',
};
const refusalOf = (error: unknown) => {
  if (!(error instanceof ApiError) || (error.status !== 409 && error.status !== 429)) return null;
  const code = (error.body as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? (REFUSALS[code] ?? null) : null;
};

/**
 * « Demander au créancier » (lot T): a missing attachment, an agreement on a plan, another question. The portal of the
 * creditors has no messaging (question 162): the request leaves by e-mail from the colleague's OVH mailbox to the main
 * contact of the creditor, and the history of the case notes it.
 */
export function CreditorRequest({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [topic, setTopic] = useState<CreditorRequestTopic>('MISSING_ATTACHMENT');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [refusal, setRefusal] = useState<string | null>(null);
  const contact = data.creditorContact;
  const post = async () => {
    try {
      await change(`/cases/${data.id}/creditor-requests`, { body: { topic, text, to: contact!.email } });
    } catch (failure) {
      const reason = refusalOf(failure);
      if (!reason) throw failure;
      setRefusal(reason);
      return;
    }
    toast({ message: 'Demande envoyée au créancier.' });
    onClose();
  };
  const send = () => {
    const parsed = creditorRequestBody.shape.text.safeParse(text);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    setRefusal(null);
    confirm({
      title: 'Envoyer cette demande au créancier ?',
      body: 'Elle part par e-mail de votre boîte OVH, avec votre signature ; l’envoi est ajouté à l’historique du dossier. Le créancier vous répond par e-mail.',
      confirmLabel: 'Envoyer la demande',
      details: [
        { k: 'Créancier', v: companyName(data.creditor) },
        { k: 'À', v: `${fullName(contact!.name)} <${emailText(contact!.email)}>` },
        { k: 'Dossier', v: `${data.isIndividual ? fullName(data.name) : companyName(data.name)} · ${data.reference}` },
        { k: 'Demande', v: CREDITOR_REQUEST_TOPICS[topic] },
        { k: 'Message', v: text.trim().slice(0, 120) },
      ],
      onConfirm: post,
    });
  };
  return (
    <Carte title="Demander au créancier" actionLabel="Fermer" onAction={onClose}>
      <div className={layout.stack}>
        {contact ? (
          <>
            <div className={layout.form}>
              <Champ
                label="Demande"
                type="select"
                value={topic}
                options={TOPICS}
                onChange={(next) => setTopic(TOPICS.find((item) => item.value === next)?.value ?? 'OTHER')}
              />
              <Champ label="Destinataire" value={`${fullName(contact.name)} · ${emailText(contact.email)}`} readOnly onChange={() => undefined} />
            </div>
            <Champ label="Message" type="textarea" rows={5} required value={text} error={error} onChange={setText} />
            {topic === 'PLAN_AGREEMENT' && (
              <Alerte
                tone="info"
                compact
                text="L’accord formel sur un échéancier de plus de 6 mois se donne dans l’espace créancier, une fois l’échéancier proposé depuis Échéanciers."
              />
            )}
          </>
        ) : (
          <Alerte tone="warning" compact text="Le créancier n’a aucun contact enregistré : ajoutez-en un sur sa fiche avant de lui écrire." />
        )}
        {refusal && <Alerte tone="danger" compact text={`La demande n’est pas partie : ${refusal}.`} />}
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton label="Envoyer la demande" icon="send" disabled={!contact} onPress={send} />
        </div>
      </div>
    </Carte>
  );
}
