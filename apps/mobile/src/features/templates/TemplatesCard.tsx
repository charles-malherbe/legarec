import {
  administersOffice,
  CUSTOM_TEMPLATE_CHANNELS,
  ADDABLE_TEMPLATE_KINDS,
  directs,
  templateCreated,
  templatesData,
  type TransactionalEmail,
} from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { open } from '../../lib/open';
import { useUser } from '../../lib/session';
import { Select } from '../../ui/forms';
import { Sheet, useToast } from '../../ui/feedback';
import { Badge, Button, Card, Chips, css, Empty, Failure, Field, Loading, Notice, Row, Txt, type Choice } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { TransactionalEmails } from './TransactionalEmails';

const TONES: Record<string, Tone> = {
  'E-mail': 'info',
  SMS: 'teal',
  Courrier: 'warning',
  LRAR: 'danger',
  Facture: 'violet',
  Devis: 'marine',
  Contrat: 'marine',
};
/** By the names they have in the address of the web portal; « Masqués », a state rather than a kind, last. */
const TABS = [
  { value: 'tous', label: 'Tous' },
  { value: 'recouvrement', label: 'Recouvrement' },
  { value: 'facturation', label: 'Facturation' },
  { value: 'e-mails-transactionnels', label: 'E-mails transactionnels' },
  { value: 'masques', label: 'Masqués' },
] as const satisfies Choice<string>[];
type Tab = (typeof TABS)[number]['value'];
type Item = z.infer<typeof templatesData>['items'][number];
const KEPT: Record<Exclude<Tab, 'e-mails-transactionnels'>, (item: Item) => boolean> = {
  tous: () => true,
  recouvrement: (item) => item.category === 'COLLECTION',
  facturation: (item) => item.category === 'BILLING',
  masques: (item) => item.hidden,
};
const STEP = 25;

export function TemplatesCard() {
  const user = useUser();
  const { onglet } = useLocalSearchParams<{ onglet?: string }>();
  const { data, error, refetch } = useApi(templatesData, '/templates');
  const [tab, setTab] = useState<Tab>(TABS.find(({ value }) => value === onglet)?.value ?? 'tous');
  const [shown, setShown] = useState(STEP);
  const [adding, setAdding] = useState(false);
  // Who imports a file adds a template: the Director and the manager (the API checks it again).
  const edits = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  const pick = (next: Tab) => {
    setTab(next);
    setShown(STEP);
  };
  const items = tab === 'e-mails-transactionnels' ? [] : (data?.items ?? []).filter(KEPT[tab]);
  return (
    <>
      <Card title="Modèles de documents">
        <Txt kind="small">
          Courriers, LRAR, e-mails et SMS de recouvrement, factures, devis et contrats du cabinet. Chaque modification est validée par le Directeur avant d’être
          utilisée.
        </Txt>
        {edits && tab !== 'e-mails-transactionnels' && <Button look="secondary" icon="plus" label="Ajouter un modèle" onPress={() => setAdding(true)} />}
        <Button look="link" icon="list" label="Liste des champs de fusion" onPress={() => open('/parametres/champs-de-fusion')} />
      </Card>
      <View style={{ marginHorizontal: -16 }}>
        <Chips<Tab> label="Catégorie de modèles" value={tab} onChange={pick} choices={[...TABS]} />
      </View>
      {tab === 'e-mails-transactionnels' ? (
        <TransactionalEmails
          changes={edits || administersOffice(user)}
          onReminders={() => pick('recouvrement')}
          onOpen={(item: TransactionalEmail) => open(`/parametres/modeles/e-mails/${item.id}`)}
        />
      ) : !data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : items.length === 0 ? (
        <Empty title="Aucun modèle masqué" text="Un modèle masqué reste ici, avec ses versions, jusqu’à ce qu’il soit réaffiché." icon="template" />
      ) : (
        <Card>
          {items.slice(0, shown).map((item, index) => (
            <Row
              key={item.id}
              last={index === Math.min(shown, items.length) - 1}
              label={[item.name, item.channel, item.hidden && 'Masqué'].filter(Boolean).join(', ')}
              onPress={() => open(`/parametres/modeles/${item.id}`)}
            >
              <View style={[css.grow, { gap: 4 }]}>
                <Txt kind="strong">{item.name}</Txt>
                <View style={css.wrap}>
                  <Badge label={item.channel} tone={TONES[item.channel] ?? 'neutral'} />
                  {item.hidden && <Badge label="Masqué" tone="neutral" />}
                </View>
                <Txt kind="small">{`Modifié le ${item.date} · utilisé ${item.uses.toLocaleString('fr-FR')} fois ce mois`}</Txt>
              </View>
            </Row>
          ))}
          {items.length > shown && <Button look="secondary" label="Afficher plus de modèles" onPress={() => setShown(shown + STEP)} />}
        </Card>
      )}
      {adding && <AddTemplate onClose={() => setAdding(false)} />}
    </>
  );
}

/** A letter, an e-mail or an SMS of recovery; its text is written on its page, then validated. */
function AddTemplate({ onClose }: { onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<(typeof ADDABLE_TEMPLATE_KINDS)[number]>('LETTER');
  const [taken, setTaken] = useState(false);
  const [busy, setBusy] = useState(false);
  const valid = name.trim().length >= 2 && name.trim().length <= 80;
  const submit = async () => {
    setTaken(false);
    setBusy(true);
    try {
      const { id } = await change('/templates', { body: { name: name.trim(), kind }, schema: templateCreated });
      toast({ message: 'Modèle ajouté : importez son texte, puis soumettez-le à validation.' });
      onClose();
      open(`/parametres/modeles/${id}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setTaken(true);
      else toast({ message: 'Le modèle n’a pas pu être ajouté. Réessayez.', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      title="Ajouter un modèle"
      busy={busy}
      onClose={onClose}
      foot={<Button label="Ajouter le modèle" busy={busy} disabled={!valid} onPress={() => void submit()} />}
    >
      <Field
        label="Nom du modèle"
        value={name}
        maxLength={80}
        placeholder="Relance après appel"
        error={taken ? 'Un modèle porte déjà ce nom.' : undefined}
        onChangeText={(value) => {
          setName(value);
          setTaken(false);
        }}
      />
      <Select
        label="Canal"
        value={kind}
        options={ADDABLE_TEMPLATE_KINDS.map((value) => ({ value, label: CUSTOM_TEMPLATE_CHANNELS[value] }))}
        onChange={setKind}
      />
      <Notice
        tone="info"
        title="Texte à écrire"
        text="Le modèle commence par un texte entre crochets, qui ne part jamais. Écrivez ensuite son texte sur sa page, puis soumettez-le à la validation du Directeur."
      />
    </Sheet>
  );
}
