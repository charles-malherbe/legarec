import {
  companyName,
  directs,
  emailText,
  firstNameCase,
  formatDateTime,
  fullName,
  handedInvitation,
  memberChanges,
  memberRemoval,
  personName,
  ROLE_LABELS,
  type Member,
  type Role,
} from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { Share, View } from 'react-native';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { errorsOf } from '../../lib/errors';
import { useUser } from '../../lib/session';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Badge, Button, Card, css, Fact, Field, Notice, Txt } from '../../ui/kit';
import { useAct } from '../useAct';
import { MemberActivity } from './MemberActivity';
import { MEMBER_STATUS, MISSIONS, rightsOn, STAFF, type Members } from './team';

const holderOf = (error: unknown) => (error instanceof ApiError && error.status === 409 ? (error.body as { holder?: string } | null)?.holder : undefined);

/** Support and administration of one account. */
export function MemberScreen({ item, data }: { item: Member; data: Members }) {
  const user = useUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [taken, setTaken] = useState('');
  const [editing, setEditing] = useState<'identity' | 'extension' | null>(null);
  const name = personName(item.firstName, item.lastName);
  const partner = item.role === 'CREDITOR';
  const rights = rightsOn(item, data, user);
  const manager = data.members.find((entry) => entry.role === 'COLLECTION_MANAGER' && entry.status === 'ACTIVE');
  const returned = `${item.cases}${manager ? ` → ${personName(manager.firstName, manager.lastName)}` : ''}`;
  const recap = [
    { k: 'Compte', v: name },
    { k: 'Adresse', v: emailText(item.email) },
  ];
  /** A role held by one person only: said on the page, which stays as it was. */
  const unlessTaken = async (run: () => Promise<unknown>, message: string) => {
    setTaken('');
    try {
      await run();
      toast({ message });
    } catch (error) {
      const holder = holderOf(error);
      if (!holder) throw error;
      setTaken(holder);
    }
  };
  const act = (action: 'reset-link' | 'require-2fa' | 'reset-2fa' | 'unlock' | 'enable', title: string, body: string, confirmLabel: string, message: string) =>
    confirm({
      title,
      body: action === 'enable' || user.role === 'DIRECTOR' ? body : `${body} Le Directeur en est prévenu.`,
      details: recap,
      confirmLabel,
      onConfirm: () => unlessTaken(() => change(`/members/${item.id}/${action}`), message),
    });
  const disable = () =>
    confirm({
      tone: 'danger',
      title: `Désactiver le compte de ${name} ?`,
      body: partner
        ? 'Le compte est désactivé (jamais supprimé). Il n’accède plus au portail partenaires ; ses dossiers et l’historique sont conservés.'
        : 'Le compte est désactivé (jamais supprimé). Ses dossiers sont réattribués par le Responsable, le mot de passe de sa boîte OVH est retiré et l’historique est conservé.',
      confirmLabel: 'Désactiver',
      reasonLabel: 'Motif',
      details: [
        { k: partner ? 'Interlocuteur' : 'Collaborateur', v: name },
        { k: 'Rôle', v: ROLE_LABELS[item.role] },
        partner ? { k: 'Créancier', v: companyName(item.creditor) } : { k: 'Dossiers à réattribuer', v: returned },
      ],
      onConfirm: async (reason) => {
        await change(`/members/${item.id}/disable`, { body: { reason, cases: item.cases } });
        toast({ message: partner ? 'Compte désactivé.' : 'Compte désactivé, dossiers remis au Responsable.' });
      },
    });
  // Never used, deleted for good; otherwise disabled as « Désactiver » does, then anonymized.
  const remove = () =>
    confirm({
      tone: 'danger',
      title: `Supprimer le compte de ${name} ?`,
      body: item.neverUsed
        ? 'Ce compte ne s’est jamais connecté et n’a rien fait dans l’application : il est supprimé définitivement. Cette action est irréversible.'
        : `Ce compte a déjà servi : il est ${item.status === 'ACTIVE' ? 'désactivé puis ' : ''}anonymisé. Son nom devient « ${partner ? 'Ancien interlocuteur' : 'Ancien collaborateur'} » ; adresse e-mail, poste, double authentification et sessions sont effacés. L’historique est conservé. Cette action est irréversible.`,
      confirmLabel: 'Supprimer le compte',
      details: [
        { k: partner ? 'Interlocuteur' : 'Collaborateur', v: name },
        { k: 'Rôle', v: ROLE_LABELS[item.role] },
        {
          k: 'Ce qui sera fait',
          v: item.neverUsed ? 'Suppression définitive (compte jamais utilisé)' : 'Désactivation et anonymisation (compte déjà utilisé)',
        },
        ...(partner ? [{ k: 'Créancier', v: companyName(item.creditor) }] : []),
        ...(item.status === 'ACTIVE' && !partner ? [{ k: 'Dossiers à réattribuer', v: returned }] : []),
      ],
      onConfirm: async () => {
        const { outcome } = await change(`/members/${item.id}/erase`, { body: { cases: item.cases, erase: item.neverUsed }, schema: memberRemoval });
        toast({ message: outcome === 'DELETED' ? 'Compte supprimé.' : 'Compte désactivé et anonymisé.' });
        router.back();
      },
    });
  return (
    <>
      <Card title={name}>
        <View style={css.wrap}>
          <Badge label={ROLE_LABELS[item.role]} tone="marine" />
          <Badge {...MEMBER_STATUS[item.status]} />
          {item.creditor && <Badge label={companyName(item.creditor)} tone="neutral" />}
          {item.locked && <Badge label="Bloqué" tone="danger" />}
        </View>
        <Txt color="text-2">{MISSIONS[item.role]}</Txt>
      </Card>
      {taken !== '' && <Notice tone="danger" text={`Ce rôle est unique et déjà attribué à ${fullName(taken)}. Retirez-le d’abord à son titulaire.`} />}
      {item.status === 'INVITED' && data.canInvite && <Invitation item={item} />}
      <RoleCard
        key={item.role}
        item={item}
        locked={rights.roleLocked}
        recap={recap}
        onSave={(role) => unlessTaken(() => change(`/members/${item.id}/role`, { method: 'PUT', body: { role } }), 'Rôle modifié.')}
      />
      <Card title="Connexion et sécurité">
        <Fact label="Double authentification" value={item.twoFactor ? 'Activée' : item.twoFactorRequired ? 'Exigée, à activer' : 'Recommandée, non activée'} />
        <Fact label="Dernière connexion" value={item.lastSeen} />
        <Fact label="Sessions ouvertes" value={String(item.sessions)} />
        {rights.supported && (
          <>
            <Button
              look="secondary"
              label="Envoyer un lien de réinitialisation"
              onPress={() =>
                act(
                  'reset-link',
                  `Envoyer un lien de réinitialisation à ${name} ?`,
                  'Le lien est valable 1 heure et à usage unique.',
                  'Envoyer le lien',
                  'Lien de réinitialisation envoyé.',
                )
              }
            />
            {rights.requires && (
              <Button
                look="secondary"
                label="Exiger la 2FA"
                onPress={() =>
                  act(
                    'require-2fa',
                    `Exiger la double authentification de ${name} ?`,
                    'Elle sera demandée à sa prochaine connexion.',
                    'Exiger la 2FA',
                    'Double authentification exigée.',
                  )
                }
              />
            )}
            {rights.resets && (
              <Button
                look="secondary"
                label="Réinitialiser la double authentification"
                onPress={() =>
                  act(
                    'reset-2fa',
                    `Réinitialiser la double authentification de ${name} ?`,
                    'Application, clé et codes de secours sont retirés, les sessions fermées. À faire après avoir vérifié l’identité de la personne.',
                    'Réinitialiser',
                    'Double authentification réinitialisée.',
                  )
                }
              />
            )}
            {item.locked && (
              <Button
                look="secondary"
                label="Débloquer"
                onPress={() =>
                  act(
                    'unlock',
                    `Débloquer le compte de ${name} ?`,
                    'Les tentatives échouées sont effacées : la connexion est possible tout de suite.',
                    'Débloquer',
                    'Compte débloqué.',
                  )
                }
              />
            )}
          </>
        )}
        {data.canDisable && item.status === 'DISABLED' && (
          <Button
            look="secondary"
            label="Réactiver le compte"
            onPress={() =>
              act('enable', `Réactiver le compte de ${name} ?`, 'Le compte retrouve son accès, sans ses anciens dossiers.', 'Réactiver', 'Compte réactivé.')
            }
          />
        )}
      </Card>
      <Card title="Identité">
        <Fact label="Nom" value={name} />
        <Fact label="Adresse" value={emailText(item.email)} />
        {!!item.login && <Fact label="Identifiant" value={item.login} />}
        {item.creditor && <Fact label="Créancier" value={companyName(item.creditor)} />}
        {!partner && <Fact label="Poste 3CX" value={item.extension ?? 'Standard seul'} />}
        {rights.editable && <Button look="secondary" icon="edit" label="Corriger le nom ou l’adresse" onPress={() => setEditing('identity')} />}
        {data.canEditExtension && item.status === 'ACTIVE' && (
          <Button look="secondary" icon="phone" label="Modifier le poste 3CX" onPress={() => setEditing('extension')} />
        )}
      </Card>
      <Card title="Activité récente">
        {item.activity.length === 0 && <Txt kind="small">Aucune activité récente.</Txt>}
        {item.activity.map((entry) => (
          <View key={entry.what + entry.when} accessible>
            <Txt>{entry.what}</Txt>
            <Txt kind="small">{entry.when}</Txt>
          </View>
        ))}
        {directs(user.role) && <Txt kind="small">Le journal d’audit se lit sur l’espace web, dans Paramètres.</Txt>}
      </Card>
      {rights.followed && <MemberActivity path={`/members/${item.id}/activity`} />}
      {rights.removable && (
        <Card title="Fermer ce compte">
          {item.status === 'ACTIVE' && <Button look="danger" label="Désactiver" spoken={`Désactiver ${name}`} onPress={disable} />}
          <Button look="danger" icon="trash" label="Supprimer" spoken={`Supprimer le compte de ${name}`} onPress={remove} />
        </Card>
      )}
      {editing === 'identity' && <IdentitySheet item={item} onClose={() => setEditing(null)} />}
      {editing === 'extension' && <ExtensionSheet item={item} onClose={() => setEditing(null)} />}
    </>
  );
}

function RoleCard(props: { item: Member; locked: string; recap: { k: string; v: string }[]; onSave: (role: Role) => Promise<void> }) {
  const { item, locked, recap, onSave } = props;
  const user = useUser();
  const confirm = useConfirm();
  const [role, setRole] = useState(item.role);
  // Nobody but the Director names a Director.
  const offered = STAFF.filter((value) => value !== 'DIRECTOR' || directs(user.role));
  return (
    <Card title="Rôle">
      {locked ? (
        <>
          <Fact label="Rôle actuel" value={ROLE_LABELS[item.role]} />
          <Txt kind="small">{locked}</Txt>
        </>
      ) : (
        <>
          <Select label="Nouveau rôle" value={role} options={offered.map((value) => ({ value, label: ROLE_LABELS[value] }))} onChange={setRole} />
          <Button
            look="secondary"
            label="Changer le rôle"
            disabled={role === item.role}
            onPress={() =>
              confirm({
                title: `Changer le rôle de ${personName(item.firstName, item.lastName)} ?`,
                body: 'Les accès changent à sa prochaine action. Un rôle unique doit d’abord être retiré à son titulaire.',
                details: [...recap, { k: 'Rôle actuel', v: ROLE_LABELS[item.role] }, { k: 'Nouveau rôle', v: ROLE_LABELS[role] }],
                confirmLabel: 'Changer le rôle',
                onConfirm: () => onSave(role),
              })
            }
          />
        </>
      )}
    </Card>
  );
}

/** Deleted, or handed over as a link shown once: kept nowhere, it goes away with the page. */
function Invitation({ item }: { item: Member }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [handed, setHanded] = useState<{ url: string; expiresAt: string } | null>(null);
  const name = personName(item.firstName, item.lastName);
  const handOver = () =>
    confirm({
      title: `Tirer un lien d’activation pour ${name} ?`,
      body: 'Pour une personne que l’e-mail d’invitation n’atteint pas : le lien est affiché une seule fois, à lui remettre en main propre. Valable 72 heures, il remplace tout lien envoyé avant ; la personne y choisit son mot de passe. Le Directeur en est prévenu.',
      confirmLabel: 'Tirer le lien',
      details: [
        { k: 'Compte', v: name },
        { k: 'Adresse', v: emailText(item.email) },
        { k: 'Rôle', v: ROLE_LABELS[item.role] },
      ],
      onConfirm: async () => setHanded(await change(`/members/${item.id}/invitation-link`, { schema: handedInvitation })),
    });
  // Expired or not, an invitation is deleted the same way.
  const cancel = () =>
    confirm({
      tone: 'danger',
      title: 'Supprimer cette invitation ?',
      body: 'Le lien envoyé ne fonctionnera plus.',
      confirmLabel: 'Supprimer l’invitation',
      details: [{ k: 'Adresse', v: emailText(item.email) }],
      onConfirm: async () => {
        await change(`/members/${item.id}`, { method: 'DELETE' });
        toast({ message: 'Invitation supprimée.' });
        router.back();
      },
    });
  return (
    <Card title="Invitation">
      {handed && (
        <>
          <Notice
            tone="warning"
            title={`Lien d’activation de ${name}`}
            text={`Affiché une seule fois. Remettez-le en main propre à ${name} (${emailText(item.email)}) ; valable jusqu’au ${formatDateTime(handed.expiresAt)}.`}
          />
          <Txt selectable>{handed.url}</Txt>
          <Button look="secondary" icon="link" label="Partager le lien" onPress={() => void Share.share({ message: handed.url })} />
          <Button look="link" label="Masquer définitivement" onPress={() => setHanded(null)} />
        </>
      )}
      <Button look="secondary" icon="link" label="Lien à remettre" spoken={`Lien à remettre : ${name}`} onPress={handOver} />
      <Button look="danger" icon="trash" label="Supprimer" spoken={`Supprimer l’invitation de ${name}`} onPress={cancel} />
    </Card>
  );
}

function IdentitySheet({ item, onClose }: { item: Member; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [value, setValue] = useState({ firstName: item.firstName, lastName: item.lastName, email: item.email, login: item.login ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  // A staff address is its OVH mailbox: it does not change here.
  const partner = item.role === 'CREDITOR';
  const renamed = item.login !== null && value.login.trim() !== item.login;
  const changed =
    renamed ||
    value.firstName.trim() !== item.firstName ||
    value.lastName.trim() !== item.lastName ||
    value.email.trim().toLowerCase() !== item.email.toLowerCase();
  const save = () => {
    const parsed = memberChanges.safeParse({ ...value, login: renamed ? value.login : undefined });
    if (!parsed.success) {
      const found = errorsOf(parsed.error);
      setErrors({
        ...(found.firstName !== undefined && { firstName: 'Ce champ est obligatoire.' }),
        ...(found.lastName !== undefined && { lastName: 'Ce champ est obligatoire.' }),
        ...(found.email !== undefined && { email: 'Saisissez une adresse e-mail valide.' }),
        ...(found.login !== undefined && { login: found.login || 'Identifiant non valable.' }),
      });
      return;
    }
    setErrors({});
    const next = parsed.data;
    const name = personName(item.firstName, item.lastName);
    confirm({
      title: `Modifier le compte de ${name} ?`,
      body: partner ? 'La nouvelle adresse sert dès la prochaine connexion.' : 'Le nom change partout où il apparaît.',
      details: [
        { k: 'Compte', v: name },
        { k: 'Nouveau nom', v: personName(next.firstName, next.lastName) },
        { k: 'Adresse', v: emailText(next.email) },
        ...(next.login ? [{ k: 'Nouvel identifiant', v: next.login }] : []),
      ],
      confirmLabel: 'Enregistrer',
      onConfirm: async () => {
        try {
          await change(`/members/${item.id}`, { method: 'PUT', body: next });
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 409) throw error;
          return setErrors(
            error.code === 'LOGIN_TAKEN'
              ? { login: 'Cet identifiant est déjà utilisé par un compte.' }
              : { email: 'Cette adresse est déjà utilisée par un compte.' },
          );
        }
        onClose();
        toast({ message: 'Compte modifié.' });
      },
    });
  };
  return (
    <Sheet
      title="Corriger le nom ou l’adresse"
      onClose={onClose}
      foot={
        <>
          <Button label="Enregistrer" disabled={!changed} onPress={save} />
          <Button look="secondary" label="Annuler" onPress={onClose} />
        </>
      }
    >
      <Field label="Prénom" value={value.firstName} maxLength={80} error={errors.firstName} onChangeText={(firstName) => setValue({ ...value, firstName })} />
      <Field label="Nom" value={value.lastName} maxLength={80} error={errors.lastName} onChangeText={(lastName) => setValue({ ...value, lastName })} />
      <Field
        label="Adresse e-mail"
        value={value.email}
        editable={partner}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        help={partner ? 'Adresse de connexion au portail partenaires.' : 'Adresse de sa boîte OVH : elle ne se change pas ici.'}
        error={errors.email}
        onChangeText={(email) => setValue({ ...value, email })}
      />
      {item.login !== null && (
        <Field
          label="Identifiant de connexion"
          value={value.login}
          maxLength={60}
          autoCapitalize="none"
          autoCorrect={false}
          help="prénom.nom : lettres sans accent, chiffres, points et traits d’union ; unique dans le cabinet. L’adresse e-mail permet toujours de se connecter."
          error={errors.login}
          onChangeText={(login) => setValue({ ...value, login })}
        />
      )}
    </Sheet>
  );
}

function ExtensionSheet({ item, onClose }: { item: Member; onClose: () => void }) {
  const change = useChange();
  const { act, busy } = useAct();
  const [extension, setExtension] = useState(item.extension ?? '');
  const put = (value: string | null) => change(`/members/${item.id}/extension`, { method: 'PUT', body: { extension: value } });
  const save = async () => {
    await act(
      () => put(extension.trim() || null),
      'Poste 3CX enregistré.',
      () => put(item.extension),
    );
    onClose();
  };
  return (
    <Sheet
      title={`Poste de ${firstNameCase(item.firstName)}`}
      onClose={onClose}
      busy={busy}
      foot={<Button label="Enregistrer" busy={busy} onPress={() => void save()} />}
    >
      <Field label="Poste 3CX" value={extension} keyboardType="number-pad" maxLength={5} help="Vide : standard seul." onChangeText={setExtension} />
    </Sheet>
  );
}
