import {
  companyName,
  emailText,
  fullName,
  phoneText,
  SENDING_REFUSALS,
  sendingRefusal,
  type CaseDetail,
  type PaymentLinkChannel,
  caseLabel,
} from '@legarec/contracts';
import { euros } from './amounts';
import { Alerte, Bouton, Champ, FenetreModale, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { ApiError } from '../../app/api';
import { isContactCap, PlafondAtteint } from '../../app/contactCap';
import { useChange } from '../../app/data';

const CHANNELS: { value: PaymentLinkChannel; label: string }[] = [
  { value: 'EMAIL', label: 'E-mail' },
  { value: 'SMS', label: 'SMS' },
];
/** A number that receives an SMS: a French mobile, or a number abroad (as the API). */
const isMobile = (value: string) => /^(0[67]\d{8}|\+[1-9]\d{6,14})$/u.test(value.replace(/[\s.]/gu, ''));
/** Why nothing has left: the words of the firm for its rules, those of the screen for the rest; null for any other failure. */
const OTHERS: Record<string, string> = {
  STOPPED: 'ce numéro a répondu STOP : il ne reçoit plus de SMS',
  NO_MAILBOX: 'vous n’avez pas encore de boîte e-mail OVH prête : le Directeur la crée dans Paramètres techniques',
  QUOTA: 'le nombre de messages de l’heure est atteint pour votre boîte',
};
const refusalOf = (error: unknown) => {
  if (!(error instanceof ApiError) || (error.status !== 409 && error.status !== 429)) return null;
  const code = (error.body as { code?: unknown } | null)?.code;
  const known = sendingRefusal.safeParse(code);
  if (known.success) return SENDING_REFUSALS[known.data];
  return typeof code === 'string' ? (OTHERS[code] ?? null) : null;
};

/**
 * « Envoyer un lien de paiement » (lot T): the address of the payment portal and how to sign in, to an address or a mobile
 * of the case. By e-mail from the colleague's OVH mailbox, by SMS through SMS Partner. The rules of the firm hold (dispute, first
 * letter, hours, cap of contacts, STOP): the API says why nothing has left.
 */
export function PaymentLinkForm({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const emails = data.contacts.filter((contact) => contact.kind === 'EMAIL').map((contact) => contact.value);
  const mobiles = data.contacts.filter((contact) => contact.kind === 'PHONE' && isMobile(contact.value)).map((contact) => contact.value);
  const [channel, setChannel] = useState<PaymentLinkChannel>(emails.length > 0 || mobiles.length === 0 ? 'EMAIL' : 'SMS');
  const choices = channel === 'EMAIL' ? emails : mobiles;
  const [recipient, setRecipient] = useState(choices[0] ?? '');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [capped, setCapped] = useState(false);
  const label = CHANNELS.find((item) => item.value === channel)?.label ?? channel;
  const details = () => [
    { k: 'Débiteur', v: `${data.isIndividual ? fullName(data.name) : companyName(data.name)} · ${caseLabel(data.identifier, data.reference)}` },
    { k: 'Canal', v: label },
    { k: 'Destinataire', v: channel === 'EMAIL' ? emailText(recipient) : phoneText(recipient) },
    { k: 'Montant dû', v: euros(data.amount) },
    { k: 'Contenu', v: 'Adresse de l’espace de paiement et identification (sans le code de paiement)' },
  ];
  const post = async (capOverride?: string) => {
    setRefusal(null);
    setCapped(false);
    try {
      await change(`/cases/${data.id}/payment-links`, { body: { channel, recipient, ...(capOverride ? { capOverride } : {}) } });
    } catch (error) {
      if (isContactCap(error)) {
        setCapped(true);
        return;
      }
      const reason = refusalOf(error);
      if (!reason) throw error;
      setRefusal(reason);
      return;
    }
    toast({ message: capOverride ? 'Lien de paiement envoyé, en dérogation au plafond de contacts.' : 'Lien de paiement envoyé.' });
    onClose();
  };
  const send = () =>
    confirm({
      title: 'Envoyer le lien de paiement ?',
      body: `Le ${channel === 'EMAIL' ? 'message part de votre boîte OVH' : 'SMS part'} immédiatement ; l’envoi est ajouté à l’historique du dossier. Le code de paiement n’y figure jamais.`,
      confirmLabel: 'Envoyer le lien',
      details: details(),
      onConfirm: () => post(),
    });
  const pickChannel = (next: string) => {
    const picked = CHANNELS.find((item) => item.value === next)?.value ?? 'EMAIL';
    setChannel(picked);
    setRecipient((picked === 'EMAIL' ? emails : mobiles)[0] ?? '');
    setRefusal(null);
    setCapped(false);
  };
  return (
    <FenetreModale open size="form" icon="send" title="Envoyer un lien de paiement" onClose={onClose}>
      <div className={layout.stack}>
        <div className={layout.form}>
          <Champ label="Canal" type="select" value={channel} options={CHANNELS} onChange={pickChannel} />
          {choices.length > 0 ? (
            <Champ
              label="Destinataire"
              type="select"
              value={recipient}
              options={choices.map((value) => ({ value, label: channel === 'EMAIL' ? emailText(value) : phoneText(value) }))}
              onChange={setRecipient}
            />
          ) : (
            <Champ label="Destinataire" value="" readOnly onChange={() => undefined} />
          )}
        </div>
        {choices.length === 0 && (
          <Alerte
            tone="warning"
            compact
            text={channel === 'EMAIL' ? 'Le dossier n’a aucune adresse e-mail.' : 'Le dossier n’a aucun numéro de mobile : un SMS ne part que vers un mobile.'}
          />
        )}
        <Alerte
          tone="info"
          compact
          text="Le débiteur reçoit l’adresse de l’espace de paiement et la manière de s’identifier ; il y trouve le montant dû, le virement et le chèque. Plafond de contacts, plages horaires et litige s’appliquent."
        />
        {refusal && <Alerte tone="danger" compact text={`Le lien n’est pas parti : ${refusal}.`} />}
        {capped && (
          <PlafondAtteint what={channel === 'SMS' ? 'Ce SMS' : 'Cet e-mail'} details={details()} onOverride={post} onDismiss={() => setCapped(false)} />
        )}
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton label="Envoyer le lien" icon="send" disabled={!recipient} onPress={send} />
        </div>
      </div>
    </FenetreModale>
  );
}
