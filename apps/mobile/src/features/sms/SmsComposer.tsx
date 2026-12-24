import { companyName, type SmsThread } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useChange } from '../../lib/data';
import { refusalOf, RefusedError } from '../../lib/refusals';
import { useConfirm, useToast } from '../../ui/feedback';
import { Select, Toggle } from '../../ui/forms';
import { Button, Card, Field, Problem, Txt } from '../../ui/kit';
import { ContactCap, isContactCap } from '../ContactCap';
import { useKeepTyped } from '../useKeepTyped';
import { composed, QUICK } from './threads';

/** The answer, shown with all that leaves with it and what it costs; confirmed before it is sent. */
export function SmsComposer({ thread, portalLink, stopNotice }: { thread: SmsThread; portalLink: string; stopNotice: string }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [draft, setDraft] = useState('');
  const [withLink, setWithLink] = useState(true);
  /** The SMS the cap of contacts stopped: nothing has left. */
  const [capped, setCapped] = useState<string | null>(null);
  useKeepTyped(!!draft.trim());
  const { text, blank, length, segments, limit, unicode, unicodeChars } = composed(draft, withLink ? portalLink : null, stopNotice);
  const detailsOf = (message: string) => [
    { k: 'Débiteur', v: companyName(thread.name) },
    { k: 'Numéro', v: thread.phone },
    { k: 'Message', v: message },
  ];
  const post = async (message: string, capOverride?: string) => {
    try {
      await change(`/sms/${thread.id}/messages`, { body: { text: message, ...(capOverride ? { capOverride } : {}) } });
    } catch (error) {
      // The cap has its own words, under the message.
      if (isContactCap(error)) return setCapped(message);
      const refusal = refusalOf(error);
      throw refusal ? new RefusedError(`Le SMS n’est pas parti : ${refusal.text}.`) : error;
    }
    setDraft('');
    setCapped(null);
    toast({ message: capOverride ? 'SMS envoyé, en dérogation au plafond de contacts.' : 'SMS envoyé.' });
  };
  const send = () =>
    confirm({
      tone: thread.stopped ? 'danger' : 'primary',
      title: `Envoyer ce SMS à ${thread.contact} ?`,
      body: thread.stopped
        ? 'Ce numéro a répondu STOP : seul un message indispensable doit être envoyé. Le gestionnaire est prévenu.'
        : 'Le SMS part immédiatement et est ajouté à l’historique du dossier.',
      confirmLabel: 'Envoyer le SMS',
      details: [...detailsOf(text), { k: 'Facturation', v: `${segments} SMS · ${length} caractères` }],
      onConfirm: () => post(text),
    });
  const quick = (value: string) => {
    const before = draft;
    setDraft(value);
    if (before.trim()) toast({ message: 'Réponse rapide insérée.', undo: () => setDraft(before) });
  };
  return (
    <Card title="Répondre par SMS">
      <Select
        label="Réponse rapide"
        value=""
        placeholder="Choisir un texte"
        options={QUICK.map(([label, value]) => ({ value, label, hint: value }))}
        onChange={quick}
      />
      <Field label="Votre SMS" multiline maxLength={1500} placeholder={`Écrire un SMS à ${thread.contact}…`} value={draft} onChangeText={setDraft} />
      <Toggle label="Ajouter le lien de l’espace paiement" description={portalLink} value={withLink} onChange={setWithLink} />
      <View>
        <Txt kind="small" color={segments > 1 ? 'danger-fg' : 'text-2'}>
          {length} caractères · {segments} SMS facturé{segments > 1 ? 's' : ''} · limite {limit}
        </Txt>
        <Txt kind="small">Mention « STOP » ajoutée automatiquement</Txt>
        {unicode && <Problem text={`Les caractères ${unicodeChars.join(' ')} font passer le SMS de 160 à 70 caractères.`} />}
        {!!blank && <Problem text={`Remplacez ${blank} avant l’envoi.`} />}
      </View>
      {capped !== null && <ContactCap what="Ce SMS" details={detailsOf(capped)} onOverride={(reason) => post(capped, reason)} />}
      <Button icon="send" label="Envoyer" disabled={!draft.trim() || !!blank} onPress={send} />
    </Card>
  );
}
