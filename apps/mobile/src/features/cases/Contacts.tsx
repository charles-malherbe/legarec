import {
  CREDITOR_REQUEST_STATES,
  CREDITOR_REQUEST_TOPICS,
  formatDate,
  formatPhone,
  fullName,
  type CaseDetail,
  type CreditorRequestItem,
} from '@legarec/contracts';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useChange } from '../../lib/data';
import { Choices } from '../../ui/Choices';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Icon, Row, Txt } from '../../ui/kit';
import { caseOf } from './shared';

type Contact = CaseDetail['contacts'][number];
const written = (item: Pick<Contact, 'kind' | 'value'>) => (item.kind === 'PHONE' ? formatPhone(item.value) : item.value);

export function Contacts({ data, dial }: { data: CaseDetail; dial: (phone: string) => void }) {
  const [chosen, setChosen] = useState<Contact | null>(null);
  const { mainContact } = data;
  return (
    <>
      <Card title="Contact principal">
        {!!mainContact.name && <Txt kind="strong">{fullName(mainContact.name)}</Txt>}
        {!!mainContact.title && <Txt kind="small">{mainContact.title}</Txt>}
        {mainContact.address ? (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Icon name="pin" />
            <Txt selectable style={css.grow}>
              {mainContact.address}
            </Txt>
          </View>
        ) : (
          <Txt color="text-2">Adresse à compléter.</Txt>
        )}
      </Card>
      <Card title="Téléphones et e-mails">
        {data.contacts.length ? (
          <View>
            {data.contacts.map((item, index) => (
              // Whoever only reads the case contacts nobody from it.
              <Row
                key={item.id}
                last={index === data.contacts.length - 1}
                label={`${item.kind === 'PHONE' ? 'Téléphone' : 'E-mail'} ${written(item)}, actions`}
                onPress={data.canAct ? () => setChosen(item) : undefined}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Icon name={item.kind === 'PHONE' ? 'phone' : 'mail'} />
                  <View style={css.grow}>
                    <Txt kind="strong">{written(item)}</Txt>
                    <Txt kind="small">{[item.label, item.primary && 'par défaut', !item.verified && 'à vérifier'].filter(Boolean).join(' · ')}</Txt>
                  </View>
                </View>
              </Row>
            ))}
          </View>
        ) : (
          <Txt color="text-2">Aucun téléphone ni e-mail connu.</Txt>
        )}
        {data.invalidEmails.map((item) => (
          <Txt key={item.id} kind="small">
            Adresse invalide, plus utilisée : {item.value}
          </Txt>
        ))}
      </Card>
      {chosen && <ContactActions caseId={data.id} contact={chosen} dial={dial} onClose={() => setChosen(null)} />}
    </>
  );
}

function ContactActions(props: { caseId: string; contact: Contact; dial: (phone: string) => void; onClose: () => void }) {
  const { caseId, contact, dial, onClose } = props;
  const change = useChange();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const phone = contact.kind === 'PHONE';
  const patch = async (body: { status?: string; primary?: boolean }, message: string) => {
    setBusy(true);
    try {
      await change(`/cases/${caseId}/coordinates/${contact.id}`, { method: 'PUT', body });
      toast({ message });
    } catch {
      toast({ tone: 'danger', message: 'Le contact n’a pas pu être modifié. Réessayez.' });
    }
    onClose();
  };
  return (
    <Sheet title={written(contact)} description={contact.label} busy={busy} onClose={onClose}>
      <Choices
        disabled={busy}
        items={[
          {
            label: phone ? 'Appeler' : 'Écrire avec l’application du téléphone',
            icon: phone ? 'phone' : 'mail',
            onPress: () => {
              onClose();
              if (phone) dial(contact.value);
              else void Linking.openURL(`mailto:${contact.value}`);
            },
          },
          !contact.primary && { label: 'Définir par défaut', icon: 'pin', onPress: () => void patch({ primary: true }, 'Contact par défaut modifié.') },
          !contact.verified && { label: 'Marquer vérifié', icon: 'check', onPress: () => void patch({ status: 'VERIFIED' }, 'Contact vérifié.') },
          {
            label: 'Marquer invalide',
            icon: 'close',
            danger: true,
            onPress: () => void patch({ status: 'INVALID', primary: false }, 'Contact marqué invalide : il ne sert plus aux relances.'),
          },
        ]}
      />
    </Sheet>
  );
}

/** What was asked of the creditor, and its answers. */
export function CreditorRequests({ data }: { data: CaseDetail }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  if (!data.creditorRequests.length) return null;
  const withdraw = (item: CreditorRequestItem) =>
    confirm({
      tone: 'danger',
      title: 'Annuler cette demande ?',
      body:
        item.channel === 'EMAIL'
          ? 'Elle disparaît de la fiche du dossier ; l’e-mail déjà parti au contact du créancier n’est pas rappelé. Le créancier n’est pas prévenu.'
          : 'Elle disparaît de l’espace du créancier et de la fiche du dossier ; le créancier n’en est pas prévenu.',
      confirmLabel: 'Annuler la demande',
      cancelLabel: 'Garder la demande',
      details: [
        { k: 'Dossier', v: caseOf(data) },
        { k: 'Demande', v: CREDITOR_REQUEST_TOPICS[item.topic] },
        { k: 'Demandée le', v: formatDate(item.askedOn) },
        { k: 'Message', v: item.text.slice(0, 120) },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/creditor-requests/${item.id}/cancel`, { method: 'PUT', body: { cancelled: true } });
        toast({ message: 'Demande annulée : le créancier ne la voit plus.' });
      },
    });
  return (
    <>
      <Txt kind="heading">Demandes au créancier</Txt>
      {data.creditorRequests.map((item) => (
        <Card key={item.id}>
          <View style={css.between}>
            <Txt kind="strong" style={css.grow}>
              {CREDITOR_REQUEST_TOPICS[item.topic]}
            </Txt>
            <Badge label={CREDITOR_REQUEST_STATES[item.state]} tone={item.state === 'OPEN' ? 'warning' : 'success'} />
          </View>
          <Txt kind="small">
            Demandée le {formatDate(item.askedOn)}
            {item.author ? ` par ${fullName(item.author)}` : ', automatiquement'}
          </Txt>
          <Txt>{item.text}</Txt>
          {item.answer && (
            <View>
              <Txt kind="strong">
                Réponse du {formatDate(item.answer.on)}, {fullName(item.answer.author)}
              </Txt>
              <Txt>{item.answer.text}</Txt>
              {item.answer.files > 0 && <Txt kind="small">Pièces jointes : {item.answer.files}, dans l’onglet Documents.</Txt>}
            </View>
          )}
          {item.state === 'OPEN' && data.canAct && <Button look="link" label="Annuler la demande" onPress={() => withdraw(item)} />}
        </Card>
      ))}
    </>
  );
}
