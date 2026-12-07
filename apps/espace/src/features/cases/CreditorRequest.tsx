import {
  companyName,
  CREDITOR_REQUEST_STATES,
  CREDITOR_REQUEST_TOPICS,
  creditorRequestBody,
  creditorRequestTopic,
  formatDate,
  fullName,
  type CaseDetail,
  type CreditorRequestItem,
  type CreditorRequestTopic,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, Champ, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';

const TOPICS = creditorRequestTopic.options.map((value) => ({ value, label: CREDITOR_REQUEST_TOPICS[value] }));
/** Why nothing was asked, in the words of the screen; null for any other failure. */
const REFUSALS: Record<string, string> = {
  NO_CREDITOR_ACCOUNT: 'le créancier n’a plus aucun compte actif dans son espace',
  CHANGED: 'le nombre de comptes de l’espace créancier a changé : rouvrez le dossier',
  CASE_CLOSED: 'le dossier est clos',
};
const refusalOf = (error: unknown) => {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const code = (error.body as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? (REFUSALS[code] ?? null) : null;
};
const accountsText = (count: number) => `${count} compte${count > 1 ? 's' : ''} actif${count > 1 ? 's' : ''}`;

/**
 * « Demander au créancier » (lot T, then « Demandes », 07/12/2026): a missing attachment, an agreement on a plan, another
 * question. The request waits in the tab « Demandes » of the creditor's space, where the creditor answers it; each active
 * account of that space is told by an e-mail that says nothing of the case, and the history of the case notes it.
 */
export function CreditorRequest({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [topic, setTopic] = useState<CreditorRequestTopic>('MISSING_ATTACHMENT');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [refusal, setRefusal] = useState<string | null>(null);
  const accounts = data.creditorAccounts;
  const post = async () => {
    try {
      await change(`/cases/${data.id}/creditor-requests`, { body: { topic, text, accounts } });
    } catch (failure) {
      const reason = refusalOf(failure);
      if (!reason) throw failure;
      setRefusal(reason);
      return;
    }
    toast({ message: 'Demande envoyée dans l’espace du créancier.' });
    onClose();
  };
  const send = () => {
    const parsed = creditorRequestBody.shape.text.safeParse(text);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    setRefusal(null);
    confirm({
      title: 'Envoyer cette demande au créancier ?',
      body: 'Elle attend dans l’onglet « Demandes » de son espace, où il vous répond. Chaque compte actif de cet espace en est averti par e-mail, sans le contenu de la demande ; l’envoi est ajouté à l’historique du dossier.',
      confirmLabel: 'Envoyer la demande',
      details: [
        { k: 'Créancier', v: companyName(data.creditor) },
        { k: 'Espace créancier', v: `${accountsText(accounts)}, averti${accounts > 1 ? 's' : ''} par e-mail` },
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
        {accounts > 0 ? (
          <>
            <div className={layout.form}>
              <Champ
                label="Demande"
                type="select"
                value={topic}
                options={TOPICS}
                onChange={(next) => setTopic(TOPICS.find((item) => item.value === next)?.value ?? 'OTHER')}
              />
              <Champ label="Destinataire" value={`Espace créancier · ${accountsText(accounts)}`} readOnly onChange={() => undefined} />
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
          <Alerte
            tone="warning"
            compact
            text="Le créancier n’a aucun compte actif dans son espace : personne ne pourrait lire la demande. Invitez un compte depuis Équipe, ou appelez-le."
          />
        )}
        {refusal && <Alerte tone="danger" compact text={`La demande n’est pas partie : ${refusal}.`} />}
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton label="Envoyer la demande" icon="send" disabled={accounts === 0} onPress={send} />
        </div>
      </div>
    </Carte>
  );
}

/**
 * The requests of the case and the answers of the creditor (07/12/2026): open ones first. « Annuler la demande » takes an
 * open one out of the creditor's space; it is reversible, so it asks nothing first and its toast says « Annuler ».
 */
export function CreditorRequests({ data }: { data: CaseDetail }) {
  const change = useChange();
  const toast = useToast();
  const items = data.creditorRequests;
  if (items.length === 0) return null;
  const cancel = async (item: CreditorRequestItem, cancelled: boolean) =>
    change(`/cases/${data.id}/creditor-requests/${item.id}/cancel`, { method: 'PUT', body: { cancelled } });
  const withdraw = async (item: CreditorRequestItem) => {
    try {
      await cancel(item, true);
    } catch {
      toast({ message: 'La demande n’a pas pu être annulée : elle a peut-être reçu une réponse. Rouvrez le dossier.', tone: 'danger' });
      return;
    }
    toast({
      message: 'Demande annulée : le créancier ne la voit plus.',
      undo: () => void cancel(item, false).catch(() => toast({ message: 'La demande n’a pas pu être rétablie.', tone: 'danger' })),
    });
  };
  return (
    <Carte title="Demandes au créancier">
      <ul className={layout.list}>
        {items.map((item) => (
          <li key={item.id} className={layout.tightStack}>
            <span className={layout.between}>
              <strong className={layout.strong}>{CREDITOR_REQUEST_TOPICS[item.topic]}</strong>
              <Badge label={CREDITOR_REQUEST_STATES[item.state]} tone={item.state === 'OPEN' ? 'warning' : 'success'} />
            </span>
            <span className={layout.muted}>
              Demandée le {formatDate(item.askedOn)} par {fullName(item.author)}
            </span>
            <span className={layout.text}>{item.text}</span>
            {item.answer && (
              <span className={layout.text}>
                <strong className={layout.strong}>
                  Réponse du {formatDate(item.answer.on)}, {fullName(item.answer.author)}
                </strong>
                <span>{item.answer.text}</span>
                {item.answer.files > 0 && (
                  <Link to="/documents" className={layout.link}>
                    {item.answer.files > 1 ? `${item.answer.files} pièces jointes` : '1 pièce jointe'} (« Pièce déposée par le créancier »), dans Documents
                  </Link>
                )}
              </span>
            )}
            {item.state === 'OPEN' && data.canAct && (
              <span>
                <Bouton
                  variant="ghost"
                  size="sm"
                  label="Annuler la demande"
                  ariaLabel={`Annuler la demande : ${CREDITOR_REQUEST_TOPICS[item.topic]} du ${formatDate(item.askedOn)}`}
                  onPress={() => void withdraw(item)}
                />
              </span>
            )}
          </li>
        ))}
      </ul>
    </Carte>
  );
}
