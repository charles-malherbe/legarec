import { absenceForm, delegationsData, directs, fullName, OWN_ROLES, profileForm, ROLE_LABELS, type AccountData } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi, useChange } from '../../lib/data';
import { explained, RefusedError } from '../../lib/refusals';
import { useAuth, useUser } from '../../lib/session';
import { useConfirm } from '../../ui/feedback';
import { DateField, Select, Toggle } from '../../ui/forms';
import { Button, Card, Fact, Field, Txt } from '../../ui/kit';
import { issuesOf } from '../cases/shared';
import { useAct } from '../useAct';

export function Profile({ data }: { data: AccountData }) {
  const user = useUser();
  return (
    <>
      <Identity data={data} />
      {directs(user.role) && <Delegations />}
      {user.role === 'DIRECTOR' && <OwnRole />}
      {user.role !== 'DEVELOPER' && <Absence data={data} />}
    </>
  );
}

/** Nobody changes their own name here (11/12/2026). */
const nameHelp = (role: string) =>
  role === 'DIRECTOR' ? 'Se corrige dans Paramètres › Comptes utilisateurs.' : 'Pour une correction, adressez-vous au Directeur.';

function Identity({ data }: { data: AccountData }) {
  const user = useUser();
  const change = useChange();
  const { act, busy } = useAct();
  const [mobile, setMobile] = useState(data.personalMobile ?? '');
  const [error, setError] = useState<string>();
  const before = data.personalMobile ?? '';
  const put = (personalMobile: string) => change('/account/profile', { method: 'PUT', body: { personalMobile } });
  const save = () => {
    const parsed = profileForm.safeParse({ personalMobile: mobile });
    setError(parsed.success ? undefined : issuesOf(parsed.error).personalMobile);
    if (parsed.success)
      void act(
        () => put(mobile),
        'Profil enregistré.',
        () => put(before).then(() => setMobile(before)),
      );
  };
  return (
    <Card title="Informations personnelles">
      <View style={{ gap: 8 }}>
        <Fact label="Prénom" value={user.firstName} />
        <Fact label="Nom" value={user.lastName} />
        <Txt kind="small">{nameHelp(user.role)}</Txt>
        <Fact label="E-mail" value={user.email} />
        <Fact label="Identifiant" value={user.login ?? 'Aucun'} />
        <Txt kind="small">Pour vous connecter, avec votre mot de passe ; votre adresse e-mail fonctionne aussi. Modifiable par qui gère l’équipe.</Txt>
        <Fact label="Fonction" value={ROLE_LABELS[user.role]} />
        <Fact label="Poste 3CX" value={user.extension ?? 'Aucun'} />
        <Txt kind="small">Modifiable par le Développeur. Le renvoi vers le mobile se règle dans 3CX.</Txt>
      </View>
      <Field
        label="Mobile personnel (facultatif)"
        value={mobile}
        onChangeText={setMobile}
        error={error}
        keyboardType="phone-pad"
        autoComplete="tel"
        help="Vu par vous, les Directeurs et le Responsable du recouvrement ; jamais par un créancier ni un débiteur. Aucun SMS n’y part. Effacé quand le compte est désactivé."
      />
      <Button label="Enregistrer" busy={busy} disabled={mobile === before} onPress={save} />
      <View style={{ gap: 4 }}>
        <Txt kind="small">Signature e-mail, ajoutée automatiquement à vos messages</Txt>
        <Txt selectable>{data.signature.join('\n')}</Txt>
      </View>
    </Card>
  );
}

/** One press each way, with an « Annuler »: the Director keeps every right during a delegation. */
function Delegations() {
  const { data } = useApi(delegationsData, '/delegations');
  const change = useChange();
  const auth = useAuth();
  const { act, busy } = useAct();
  if (!data) return null;
  const set = async (active: boolean) => {
    try {
      await change('/delegations/manager/administrative', { method: 'PUT', body: { active } });
    } catch {
      throw new RefusedError('La délégation n’a pas été modifiée.');
    }
    await auth.refresh();
  };
  return (
    <Card title="Délégations">
      <Txt kind="small">Vous gardez tous vos droits. Le retrait prend effet immédiatement.</Txt>
      <Toggle
        label="Administrative (Responsable du recouvrement)"
        description={`Responsable du recouvrement : ${fullName(data.manager.name)}. Équipe, paramètres du cabinet (hors identité et coordonnées bancaires), modèles, taux d’intérêt, comptes bancaires des créanciers, facturation et reversements, registre RGPD, attribution des dossiers, rapport mensuel au créancier.`}
        value={data.manager.administrative}
        disabled={busy}
        onChange={(active) =>
          void act(
            () => set(active),
            active ? 'Délégation redonnée.' : 'Délégation retirée.',
            () => set(!active),
          )
        }
      />
    </Card>
  );
}

/** Why the API refused it, in the words of the firm. */
const OWN_ROLE_REFUSALS: Record<string, string> = {
  LAST_DIRECTOR: 'Vous êtes le seul Directeur actif : nommez d’abord un autre Directeur dans Paramètres › Comptes utilisateurs.',
  ROLE_TAKEN: 'Le rôle de Responsable du recouvrement est déjà tenu : il n’y en a qu’un.',
};
/** « Changer mon rôle »: the Director alone, after a confirmation and a proof of identity. Every session closes. */
function OwnRole() {
  const change = useChange();
  const confirm = useConfirm();
  const [role, setRole] = useState<(typeof OWN_ROLES)[number]>('COLLECTION_MANAGER');
  const ask = () =>
    confirm({
      title: `Devenir ${ROLE_LABELS[role]} ?`,
      body: 'Vous perdez les droits du Directeur dès maintenant. Vos dossiers reviennent sans gestionnaire, toutes vos sessions sont fermées et vous vous reconnecterez avec ce rôle. Seul un autre Directeur pourra vous nommer de nouveau Directeur.',
      confirmLabel: 'Changer mon rôle',
      tone: 'danger',
      details: [
        { k: 'Rôle actuel', v: ROLE_LABELS.DIRECTOR },
        { k: 'Nouveau rôle', v: ROLE_LABELS[role] },
      ],
      onConfirm: () => explained(change('/account/role', { method: 'PUT', body: { role } }), (reason) => reason, OWN_ROLE_REFUSALS),
    });
  return (
    <Card title="Mon rôle">
      <Txt kind="small">Réservé au Directeur. Jamais le dernier Directeur actif du cabinet.</Txt>
      <Select label="Nouveau rôle" value={role} options={OWN_ROLES.map((value) => ({ value, label: ROLE_LABELS[value] }))} onChange={setRole} />
      <Button look="danger" label="Changer mon rôle" onPress={ask} />
    </Card>
  );
}

function Absence({ data }: { data: AccountData }) {
  const change = useChange();
  const { act, busy } = useAct();
  const [absence, setAbsence] = useState(data.absence);
  const [error, setError] = useState<string>();
  const put = (body: AccountData['absence']) => change('/account/absence', { method: 'PUT', body });
  const save = () => {
    const parsed = absenceForm.safeParse(absence);
    setError(parsed.success ? undefined : issuesOf(parsed.error).to);
    const before = data.absence;
    if (parsed.success)
      void act(
        () => put(absence),
        'Absence enregistrée.',
        () => put(before).then(() => setAbsence(before)),
      );
  };
  return (
    <Card title="Absence et remplacement">
      <Txt kind="small">
        Pendant votre absence, votre remplaçant reçoit des notifications neutres, sans accès à vos dossiers ; le Responsable peut les réattribuer.
      </Txt>
      <Select
        label="Remplaçant"
        value={absence.substituteId}
        options={[{ value: '', label: 'Aucun' }, ...data.substitutes.map((item) => ({ value: item.id, label: fullName(item.name) }))]}
        onChange={(substituteId) => setAbsence({ ...absence, substituteId })}
      />
      <DateField label="Du" value={absence.from} onChange={(from) => setAbsence({ ...absence, from })} />
      <DateField label="Au" value={absence.to} error={error} onChange={(to) => setAbsence({ ...absence, to })} />
      {!!(absence.from || absence.to) && (
        <Button look="link" icon="close" label="Effacer les dates" onPress={() => setAbsence({ ...absence, from: '', to: '' })} />
      )}
      <Toggle label="Envoyer une réponse automatique aux débiteurs" value={absence.autoReply} onChange={(autoReply) => setAbsence({ ...absence, autoReply })} />
      <Button look="secondary" label="Enregistrer l’absence" busy={busy} onPress={save} />
    </Card>
  );
}
