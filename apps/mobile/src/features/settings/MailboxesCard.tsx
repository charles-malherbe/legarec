import { emailText, fullName, mailboxesData, redirectionTarget, todayInParis, type Mailbox, mailboxReadText } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi, useChange } from '../../lib/data';
import { open } from '../../lib/open';
import { DateField } from '../../ui/forms';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Fact, Failure, Field, Loading, Notice, Row, Stat, Txt } from '../../ui/kit';
import { Meter } from '../../ui/Meter';
import { attempt, CONNECTION, KIND, problemText, size, spaceTone, troubled, used } from './mailboxes';

const HISTORY_SHOWN = 10;
const onWeb = () => open('/parametres/techniques/boites', { onWeb: true });
const dayText = (iso: string) => iso.split('-').reverse().join('/');

/**
 * The OVH mailboxes: their state, their redirections, their automatic reply and their removal. Creating a mailbox and changing
 * a password show that password: both stay on the web portal (24/12/2026).
 */
export function MailboxesCard({ canEdit }: { canEdit: boolean }) {
  const { data, error, refetch } = useApi(mailboxesData, '/mailboxes');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [openId, setOpenId] = useState<string | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const { items, requests } = data;
  const current = items.find((item) => item.id === openId);
  const history = allHistory ? data.history : data.history.slice(0, HISTORY_SHOWN);
  const refuse = (request: (typeof requests)[number]) =>
    confirm({
      tone: 'danger',
      title: 'Refuser cette demande de boîte ?',
      body: 'Le compte du collaborateur n’est pas touché.',
      details: [
        { k: 'Collaborateur', v: fullName(request.holder) },
        { k: 'Adresse', v: `${request.local}@legarec.fr` },
      ],
      confirmLabel: 'Refuser la demande',
      onConfirm: async () => {
        await attempt(change(`/mailboxes/requests/${request.id}`, { method: 'DELETE' }));
        toast({ message: 'Demande refusée.' });
      },
    });
  return (
    <>
      <View style={css.wrap}>
        <Stat label="Boîtes" value={String(items.length)} sub={`dont ${items.filter((item) => item.holder).length} nominatives`} />
        <Stat
          label="Connectées"
          value={`${items.filter((item) => item.connection === 'OK').length} / ${items.length}`}
          sub="SMTP et IMAP"
          tone={items.some((item) => item.connection === 'ERROR') ? 'danger' : undefined}
        />
        <Stat
          label="À traiter"
          value={String(items.filter(troubled).length + requests.length)}
          sub={`${requests.length} demande${requests.length > 1 ? 's' : ''} de boîte`}
        />
      </View>
      {requests.length > 0 && (
        <Card title="Demandes de boîte">
          <Txt kind="small">Créées à l’invitation d’un collaborateur.</Txt>
          {requests.map((request) => (
            <View key={request.id} style={{ gap: 8 }}>
              <Txt kind="strong" selectable>
                {request.local}@legarec.fr
              </Txt>
              <Txt kind="small">
                {fullName(request.holder)} · demandée par {fullName(request.requestedBy)}
              </Txt>
              {request.taken && (
                <Notice
                  tone="warning"
                  title="Adresse déjà prise"
                  text="Cette adresse existe déjà dans la liste des boîtes : la demande ne peut plus qu’être refusée."
                />
              )}
              {canEdit && (
                <>
                  {!request.taken && (
                    <Button
                      look="secondary"
                      icon="external"
                      label="Créer la boîte dans l’espace web"
                      spoken={`Créer la boîte dans l’espace web : ${request.local}@legarec.fr`}
                      onPress={onWeb}
                    />
                  )}
                  <Button look="link" label="Refuser" spoken={`Refuser : ${request.local}@legarec.fr`} onPress={() => refuse(request)} />
                </>
              )}
            </View>
          ))}
        </Card>
      )}
      <Card title="Boîtes e-mail">
        <Txt kind="small">Boîtes OVH MX Plan du domaine legarec.fr. Toute action est inscrite à l’historique.</Txt>
        {canEdit && <Button look="secondary" icon="external" label="Créer une boîte dans l’espace web" onPress={onWeb} />}
        <View>
          {items.map((item, index) => (
            <Row
              key={item.id}
              last={index === items.length - 1}
              label={`Gérer : ${item.address}, ${CONNECTION[item.connection].label}`}
              onPress={() => setOpenId(item.id)}
            >
              <View style={{ gap: 4 }}>
                <Txt kind="strong">{item.address}</Txt>
                <Txt kind="small">{item.kind === 'SHARED' ? 'Boîte partagée · réception seule' : item.holder ? fullName(item.holder) : KIND.FUNCTION}</Txt>
                <Txt kind="small">{`${size(item.usedMb)} sur ${size(item.sizeMb)} (${used(item)} %)`}</Txt>
                <Badge {...CONNECTION[item.connection]} />
              </View>
            </Row>
          ))}
        </View>
      </Card>
      {data.history.length > 0 && (
        <Card title="Historique des boîtes">
          <Txt kind="small">{`${data.history.length} action${data.history.length > 1 ? 's' : ''}, la plus récente en premier.`}</Txt>
          {history.map((item) => (
            <View key={item.id} accessible>
              <Txt kind="strong">{item.what}</Txt>
              <Txt kind="small">{`${item.when} · ${fullName(item.who)}${item.onBehalfOf ? `, pour le compte de ${fullName(item.onBehalfOf)}` : ''}`}</Txt>
            </View>
          ))}
          {data.history.length > HISTORY_SHOWN && (
            <Button
              look="link"
              label={allHistory ? 'Afficher les 10 dernières' : `Afficher tout l’historique (${data.history.length})`}
              onPress={() => setAllHistory(!allHistory)}
            />
          )}
        </Card>
      )}
      {current && <Manage key={current.id} item={current} canEdit={canEdit} onClose={() => setOpenId(null)} />}
    </>
  );
}

/** « Gérer » a mailbox (11/12/2026): its state at a glance, then one part per subject. Every change is confirmed. */
function Manage({ item, canEdit, onClose }: { item: Mailbox; canEdit: boolean; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [to, setTo] = useState('');
  const [toError, setToError] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [reply, setReply] = useState(item.autoReply?.text ?? '');
  const [until, setUntil] = useState(item.autoReply?.until ?? '');
  const removing = item.connection === 'REMOVING';
  const acts = canEdit && !removing;
  const path = `/mailboxes/${item.id}`;
  const holder = item.holder ? fullName(item.holder) : KIND[item.kind];
  const recap = [
    { k: 'Boîte', v: emailText(item.address) },
    { k: 'Rattachée à', v: holder },
  ];
  const redirect = () => {
    const parsed = redirectionTarget.safeParse(to.trim());
    if (!parsed.success) return setToError(parsed.error.issues[0]?.message ?? '');
    setToError('');
    confirm({
      title: editing ? 'Modifier cette redirection ?' : 'Créer cette redirection ?',
      body: 'Les messages reçus sont transmis à l’adresse de destination.',
      details: [...recap, { k: 'Destination', v: parsed.data }],
      confirmLabel: editing ? 'Modifier la redirection' : 'Créer la redirection',
      onConfirm: async () => {
        await attempt(change(`${path}/redirections${editing ? `/${editing}` : ''}`, { method: editing ? 'PUT' : 'POST', body: { to: parsed.data } }));
        setTo('');
        setEditing(null);
        toast({ message: 'Redirection enregistrée.' });
      },
    });
  };
  const dropRedirection = (id: string, target: string) =>
    confirm({
      tone: 'danger',
      title: 'Supprimer cette redirection ?',
      body: 'Les prochains messages ne seront plus transmis.',
      details: [...recap, { k: 'Destination', v: target }],
      confirmLabel: 'Supprimer la redirection',
      onConfirm: async () => {
        await attempt(change(`${path}/redirections/${id}`, { method: 'DELETE' }));
        toast({ message: 'Redirection supprimée.' });
      },
    });
  const saveReply = () =>
    confirm({
      title: 'Enregistrer cette réponse automatique ?',
      body: 'Elle est envoyée à chaque personne qui écrit à cette boîte.',
      details: [...recap, { k: 'Jusqu’au', v: until ? dayText(until) : 'Sans date de fin' }],
      confirmLabel: 'Enregistrer la réponse',
      onConfirm: async () => {
        await attempt(change(`${path}/auto-reply`, { method: 'PUT', body: { text: reply, until: until || null } }));
        toast({ message: 'Réponse automatique enregistrée.' });
      },
    });
  const dropReply = () =>
    confirm({
      tone: 'danger',
      title: 'Supprimer la réponse automatique ?',
      body: 'Les personnes qui écrivent à cette boîte ne recevront plus de réponse automatique.',
      details: recap,
      confirmLabel: 'Supprimer la réponse',
      onConfirm: async () => {
        await attempt(change(`${path}/auto-reply`, { method: 'DELETE' }));
        setReply('');
        setUntil('');
        toast({ message: 'Réponse automatique supprimée.' });
      },
    });
  // Irreversible (10/12/2026): its whole address typed again, the identity proved.
  const remove = () =>
    confirm({
      tone: 'danger',
      title: `Supprimer la boîte ${item.address} ?`,
      body: 'La boîte est supprimée chez OVH avec tous ses messages, effacés définitivement ; ses redirections et sa réponse automatique aussi. Son mot de passe est effacé tout de suite. Cette action est irréversible.',
      details: [...recap, { k: 'Espace utilisé', v: `${size(item.usedMb)} sur ${size(item.sizeMb)}` }],
      typeToConfirm: { label: 'Adresse complète de la boîte', expected: item.address },
      confirmLabel: 'Supprimer la boîte',
      onConfirm: async () => {
        await attempt(change(`${path}/remove`, { body: { address: item.address } }));
        onClose();
        toast({ message: 'Suppression demandée à OVH.' });
      },
    });
  const share = used(item);
  return (
    <Sheet title={item.address} description={holder} onClose={onClose}>
      <View style={css.wrap}>
        <Badge label={KIND[item.kind]} tone="marine" />
        <Badge {...CONNECTION[item.connection]} />
        {item.protected && <Badge label="Protégée" tone="neutral" />}
        {item.autoReply && <Badge label="Réponse automatique active" tone="info" />}
      </View>
      {item.protected && (
        <Notice
          tone="info"
          text="Boîte protégée, en réception seule : ni changement de mot de passe, ni réponse automatique, ni suppression depuis l’application."
        />
      )}
      {!canEdit && <Notice tone="neutral" text="Lecture seule." />}
      {item.reading?.error && <Notice tone="danger" title="Boîte non lue" text={mailboxReadText(item.reading.error, item.protected)} />}
      {item.problem && (
        <Notice tone="danger" title={item.removing ? 'Suppression refusée par OVH' : 'Refusé par OVH'} text={problemText(item.problem, item.removing)} />
      )}
      {removing && <Notice tone="info" text="Suppression en cours chez OVH : la boîte disparaît de la liste une fois supprimée." />}
      <Txt kind="heading">État de la boîte</Txt>
      <Fact label="Rattachée à" value={holder} />
      <Fact label="SMTP / IMAP" value={CONNECTION[item.connection].label} />
      <Fact
        label="Mot de passe"
        value={
          item.protected ? 'Gardé dans le coffre' : item.passwordChangedOn ? `Changé le ${item.passwordChangedOn}` : 'Inconnu de l’application : à changer'
        }
      />
      <Meter label="Espace utilisé" value={`${share} %`} percent={share} detail={`${size(item.usedMb)} sur ${size(item.sizeMb)}`} tone={spaceTone(share)} />
      {acts && !item.protected && <Button look="secondary" icon="external" label="Changer le mot de passe dans l’espace web" onPress={onWeb} />}
      <Txt kind="heading">Redirections</Txt>
      {item.redirections.length === 0 && <Txt color="text-2">Aucune redirection : les messages restent dans la boîte.</Txt>}
      {item.redirections.map((entry) => (
        <View key={entry.id} style={{ gap: 4 }}>
          <Txt kind="strong" selectable>
            {entry.to}
          </Txt>
          {acts && (
            <View style={css.wrap}>
              <Button
                look="secondary"
                label="Modifier"
                spoken={`Modifier : ${entry.to}`}
                onPress={() => {
                  setEditing(entry.id);
                  setTo(entry.to);
                  setToError('');
                }}
              />
              <Button look="link" label="Supprimer" spoken={`Supprimer : ${entry.to}`} onPress={() => dropRedirection(entry.id, entry.to)} />
            </View>
          )}
        </View>
      ))}
      {acts && (
        <>
          <Field
            label={editing ? 'Nouvelle destination' : 'Rediriger vers'}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            value={to}
            error={toError}
            onChangeText={setTo}
          />
          <Button look="secondary" label={editing ? 'Modifier la redirection' : 'Créer la redirection'} onPress={redirect} />
          {editing && (
            <Button
              look="link"
              label="Annuler la modification"
              onPress={() => {
                setEditing(null);
                setTo('');
                setToError('');
              }}
            />
          )}
        </>
      )}
      {!item.protected && (
        <>
          <Txt kind="heading">Réponse automatique</Txt>
          <Txt color="text-2">
            {item.autoReply
              ? item.autoReply.until
                ? `Active jusqu’au ${dayText(item.autoReply.until)}.`
                : 'Active, sans date de fin.'
              : 'Aucune réponse automatique.'}
          </Txt>
          <Field label="Texte de la réponse" multiline value={reply} editable={acts} onChangeText={setReply} />
          <DateField label="Jusqu’au (facultatif)" value={until} min={todayInParis()} disabled={!acts} onChange={setUntil} />
          {acts && (
            <>
              {!!until && <Button look="link" label="Sans date de fin" onPress={() => setUntil('')} />}
              <Button look="secondary" label="Enregistrer la réponse automatique" disabled={!reply.trim()} onPress={saveReply} />
              {item.autoReply && <Button look="danger" label="Supprimer la réponse automatique" onPress={dropReply} />}
            </>
          )}
        </>
      )}
      {acts && !item.protected && item.holder && !item.removing && (
        <>
          <Txt kind="heading">Départ du collaborateur</Txt>
          <Txt color="text-2">Trois étapes, chacune confirmée. Le compte se désactive ensuite depuis Équipe.</Txt>
          <Button look="secondary" icon="external" label="Suivre les étapes dans l’espace web" onPress={onWeb} />
        </>
      )}
      {acts && !item.protected && (
        <>
          <Txt kind="heading">Suppression</Txt>
          {item.removable ? (
            <>
              <Txt color="text-2">Définitive : la boîte et tous ses messages sont effacés chez OVH.</Txt>
              <Button look="danger" label="Supprimer la boîte" onPress={remove} />
            </>
          ) : (
            <Txt kind="small">Le collaborateur de cette boîte est encore actif ou invité : désactivez d’abord son compte dans Équipe.</Txt>
          )}
        </>
      )}
    </Sheet>
  );
}
