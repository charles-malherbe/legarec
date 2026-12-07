import type { CaseDetail, LetterTemplate, ReminderChannel } from '@legarec/contracts';
import { companyName, emailText, formatCents, formatDate, fullName, phoneText, reminderAmount, SENDING_REFUSALS, sendingRefusal } from '@legarec/contracts';
import { Alerte, Bouton, Carte, Champ, useConfirm, useToast, type ConfirmDetail } from '@legarec/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { registerComparison, sireneQuery } from './RegisterCard';
import layout from '@legarec/ui/layout.module.css';

/** The labels of the screen, and the codes the API reads. */
const CHANNELS: { value: ReminderChannel; label: string }[] = [
  { value: 'EMAIL', label: 'E-mail' },
  { value: 'REGISTERED_LETTER', label: 'Courrier recommandé' },
  { value: 'SMS', label: 'SMS' },
];
type Template = Extract<LetterTemplate, 'FRIENDLY' | 'FIRM' | 'FORMAL_NOTICE'>;
const TEMPLATES: { value: Template; label: string }[] = [
  { value: 'FIRM', label: 'Relance ferme (niveau 3)' },
  { value: 'FRIENDLY', label: 'Rappel amiable' },
  { value: 'FORMAL_NOTICE', label: 'Mise en demeure' },
];
/** The validated e-mail each template leaves with (question 212): what it announces depends on it. */
const LEVELS: Record<Template, number> = { FRIENDLY: 1, FIRM: 2, FORMAL_NOTICE: 3 };
const labelOf = <T extends string>(items: { value: T; label: string }[], value: T) => items.find((item) => item.value === value)?.label ?? value;
/** Why the API refused: its code and the words of the firm; null for any other failure. */
export const refusalOf = (error: unknown) => {
  const code = error instanceof ApiError && error.status === 409 ? sendingRefusal.safeParse((error.body as { code?: unknown } | null)?.code) : null;
  return code?.success ? { code: code.data, text: SENDING_REFUSALS[code.data] } : null;
};
/** Who may send beyond the cap of contacts, with a reason (question 214): the API and PostgreSQL ask it again. */
const OVERRIDERS = new Set(['COLLECTION_MANAGER', 'DIRECTOR']);
/**
 * By text, a reminder is not linked to the space yet (the API refuses it): said by the button, before any confirmation.
 * Before the first letter, the rule of the first letter is said instead, the button disabled.
 */
const SMS_SOON = 'la relance par SMS n’est pas encore reliée à l’espace ; écrivez au débiteur depuis la page SMS.';
/** How long the confirmation of a registered letter waits for the register before saying it out of reach (lot 8). */
const REGISTER_WAIT = 4000;
/** The answer of `promise`, or null once `ms` have passed. */
const within = <T,>(promise: Promise<T>, ms: number) =>
  new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    void promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });

export function ReminderForm({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const [comparing, setComparing] = useState(false);
  // Before the first letter, the only reminder is the friendly one by registered letter (question 83): offered first.
  const [channel, setChannel] = useState<ReminderChannel>(data.firstLetter ? 'EMAIL' : 'REGISTERED_LETTER');
  const [template, setTemplate] = useState<Template>(data.firstLetter ? 'FIRM' : 'FRIENDLY');
  const [recipient, setRecipient] = useState(data.firstLetter ? data.mainContact.email : data.mainContact.address);
  const [refusal, setRefusal] = useState<ReturnType<typeof refusalOf>>(null);
  // An e-mail only leaves for an address of the case: the API refuses any other.
  const addresses = data.contacts.filter((contact) => contact.kind === 'EMAIL').map((contact) => contact.value);
  const numbers = data.invoices.map((invoice) => invoice.number).join(', ');
  const [message, setMessage] = useState(
    `Madame, Monsieur,\n\nNous intervenons pour le compte de notre client ${data.creditor}. Malgré nos précédentes relances, les factures ${numbers}, d'un montant total de ${formatCents(data.principal)}, restent impayées. Nous vous remercions de procéder au règlement sous 8 jours.${data.firstLetter ? `\n\nRéférence de notre premier courrier : ${data.firstLetter.reference} du ${formatDate(data.firstLetter.date)}.` : ''}`,
  );
  const registered = channel === 'REGISTERED_LETTER';
  const byEmail = channel === 'EMAIL';
  /** An e-mail and a registered letter leave with the validated text of their template (questions 212 and 210). */
  const validated = byEmail || registered;
  /**
   * Only a registered letter becomes the first letter, and nothing leaves before it (question 83): no e-mail, no SMS, no
   * firm reminder. Every reminder after it recalls its reference and date.
   */
  const blocked = !data.firstLetter && !(registered && template === 'FRIENDLY');
  const register = data.register;
  // The register of a company is read as soon as a registered letter is chosen, for its confirmation (lot 8).
  useQuery({ ...sireneQuery(register?.siret ?? ''), enabled: registered && register?.kind === 'COMPANY' });
  /**
   * What the register says of the address of the case, for the confirmation of a registered letter (lot 8, 07/12/2026):
   * for a company, or a sole trader once the register was asked from the card (decision of 28/11/2026); nothing for an
   * individual nor without a SIRET. Information only: an address that differs, a closed establishment or a register out
   * of reach never stop the letter.
   */
  const comparison = async (): Promise<ConfirmDetail[]> => {
    if (!registered || !register) return [];
    const query = sireneQuery(register.siret);
    if (register.kind !== 'COMPANY' && queryClient.getQueryState(query.queryKey)?.status !== 'success') return [];
    setComparing(true);
    try {
      const record = await within(queryClient.fetchQuery(query), REGISTER_WAIT);
      return [{ k: 'Répertoire Sirene', v: registerComparison(record, data.mainContact.address) }];
    } finally {
      setComparing(false);
    }
  };
  const pickChannel = (next: string) => {
    const picked = CHANNELS.find((item) => item.value === next)?.value ?? 'EMAIL';
    setChannel(picked);
    setRefusal(null);
    const { email, phone, address } = data.mainContact;
    setRecipient(picked === 'SMS' ? phone : picked === 'EMAIL' ? email : address);
  };
  const details = (address: ConfirmDetail[] = []) => [
    { k: 'Débiteur', v: data.isIndividual ? fullName(data.name) : companyName(data.name) },
    { k: 'Canal', v: labelOf(CHANNELS, channel) },
    { k: 'Modèle', v: labelOf(TEMPLATES, template) },
    { k: 'Destinataire', v: byEmail ? emailText(recipient) : channel === 'SMS' ? phoneText(recipient) : recipient },
    ...address,
    // What the e-mail or the letter of this level announces (question 213). For texts, not open yet, nothing exact to show.
    ...(validated ? [{ k: 'Montant', v: formatCents(reminderAmount(LEVELS[template], data)) }] : []),
    { k: 'Premier courrier', v: data.firstLetter ? `${data.firstLetter.reference} du ${formatDate(data.firstLetter.date)}` : 'Cette relance' },
  ];
  /** Sends; a refusal of a rule of the firm is said in the form, and nothing has left. */
  const post = async (capOverride?: string) => {
    try {
      // An e-mail or a letter leaves with the validated text of its template: no typed text is sent nor kept.
      await change(`/cases/${data.id}/reminders`, {
        body: { channel, template, recipient, ...(validated ? {} : { message }), ...(capOverride ? { capOverride } : {}) },
      });
    } catch (error) {
      const reason = refusalOf(error);
      if (!reason) throw error;
      setRefusal(reason);
      return;
    }
    toast({ message: capOverride ? 'Relance envoyée, en dérogation au plafond de contacts.' : 'Relance envoyée.' });
    onClose();
  };
  const mayOverride = byEmail && OVERRIDERS.has(user.role) && refusal?.code === 'CONTACT_CAP';
  /** Question 214: one reminder beyond the cap, with a reason kept on the sending. */
  const override = () =>
    confirm({
      title: 'Déroger au plafond de contacts ?',
      tone: 'danger',
      body: 'Le plafond de contacts de ce débiteur est atteint. Cette relance part malgré tout ; la dérogation est notée dans l’historique du dossier et dans le journal d’audit.',
      confirmLabel: 'Envoyer en dérogation',
      details: details(),
      reasonLabel: 'Motif de la dérogation',
      reasonPlaceholder: 'Ex. : le débiteur a demandé ce rappel par téléphone…',
      reasonHelp: 'Obligatoire, 10 caractères au moins · conservé avec l’envoi',
      reasonMinLength: 10,
      onConfirm: (reason) => post(reason.trim()),
    });
  const send = async () => {
    const address = await comparison();
    confirm({
      title: 'Envoyer cette relance ?',
      tone: registered ? 'danger' : 'primary',
      body: `${registered ? 'Une lettre recommandée ne peut plus être annulée une fois envoyée. ' : ''}La relance part immédiatement ; l’envoi est ajouté à l’historique du dossier. Les mentions obligatoires du modèle sont ajoutées automatiquement.`,
      confirmLabel: 'Envoyer la relance',
      details: details(address),
      onConfirm: () => post(),
    });
  };
  return (
    <Carte title={`Nouvelle relance — niveau ${data.remindersSent + 1}`} actionLabel="Fermer" onAction={onClose}>
      <div className={layout.stack}>
        <div className={layout.form}>
          <Champ label="Canal" type="select" value={channel} options={CHANNELS} onChange={pickChannel} />
          <Champ
            label="Modèle"
            type="select"
            value={template}
            options={TEMPLATES}
            onChange={(next) => {
              setTemplate(TEMPLATES.find((item) => item.value === next)?.value ?? 'FIRM');
              setRefusal(null);
            }}
          />
          {byEmail && addresses.length > 0 ? (
            <Champ
              label="Destinataire"
              type="select"
              value={recipient}
              options={addresses.map((address) => ({ value: address, label: emailText(address) }))}
              onChange={setRecipient}
            />
          ) : registered ? (
            // The letter leaves for the postal address of the case, as the post reads it: changed on the case only.
            <Champ label="Destinataire" value={recipient} readOnly onChange={setRecipient} />
          ) : (
            <Champ label="Destinataire" value={recipient} onChange={setRecipient} />
          )}
        </div>
        {byEmail ? (
          <Alerte tone="info" compact text="Par e-mail, la relance part avec le texte validé du modèle." />
        ) : registered ? (
          <Alerte
            tone="info"
            compact
            text="Le courrier part avec le texte validé du modèle, en lettre recommandée avec accusé de réception, à l’adresse postale du dossier. Une copie est classée dans les documents du dossier."
          />
        ) : (
          <Champ label="Message" type="textarea" rows={7} value={message} onChange={setMessage} />
        )}
        {blocked && (
          <Alerte
            tone="danger"
            compact
            text="Aucun premier courrier n’est enregistré pour ce dossier. Le premier courrier est toujours le rappel amiable par courrier recommandé : aucun e-mail ni SMS ne part avant lui, et chaque relance suivante rappelle sa référence et sa date."
          />
        )}
        {refusal && <Alerte tone="danger" compact text={`La relance n’est pas partie : ${refusal.text}.`} />}
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          {mayOverride && <Bouton variant="secondary" label="Déroger au plafond" onPress={override} />}
          <Bouton
            label="Envoyer la relance"
            loading={comparing}
            disabled={blocked || !recipient.trim() || (!validated && !message.trim())}
            soon={channel === 'SMS' && !blocked ? SMS_SOON : undefined}
            onPress={() => void send()}
          />
        </div>
      </div>
    </Carte>
  );
}
