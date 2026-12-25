import { companyName, emailText, fullName, membersData, personName, ROLE_LABELS, type Role } from '@legarec/contracts';
import { useState } from 'react';
import { Allowed, ForDirector } from '../../features/Page';
import { addressProblem, STAFF, type Members } from '../../features/team/team';
import { useKeepTyped } from '../../features/useKeepTyped';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { Select } from '../../ui/forms';
import { Button, Card, Failure, Field, Notice, PageOutline } from '../../ui/kit';

export default function NewMemberPage() {
  return (
    <Allowed path="/equipe">
      <Loaded />
    </Allowed>
  );
}
function Loaded() {
  const { data, error, refetch } = useApi(membersData, '/members');
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <PageOutline />;
  if (!data.canInvite) return <Failure error={new ApiError(403, null)} onRetry={() => void refetch()} />;
  return <Form creditors={data.creditors} />;
}

function Form({ creditors }: Pick<Members, 'creditors'>) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('CLAIMS_OFFICER');
  const [creditorId, setCreditorId] = useState('');
  const [refused, setRefused] = useState('');
  const [touched, setTouched] = useState(false);
  const leave = useKeepTyped(!!(firstName || lastName || email));
  const partner = role === 'CREDITOR';
  const problem = addressProblem(email, partner);
  const valid = firstName.trim() && lastName.trim() && !problem && (!partner || creditorId);
  const submit = () =>
    confirm({
      title: 'Envoyer cette invitation ?',
      body: partner
        ? 'La personne reçoit un lien valable 72 heures pour choisir son mot de passe.'
        : 'La personne reçoit, dès que sa boîte est créée, un lien valable 72 heures pour choisir son mot de passe.',
      confirmLabel: 'Envoyer l’invitation',
      details: [
        { k: 'Nom', v: personName(firstName, lastName) },
        { k: 'Adresse', v: emailText(email) },
        { k: 'Rôle', v: ROLE_LABELS[role] },
        ...(partner
          ? [{ k: 'Créancier', v: companyName(creditors.find((item) => item.id === creditorId)?.name) }]
          : [{ k: 'Boîte e-mail', v: 'Demandée au Développeur' }]),
      ],
      onConfirm: async () => {
        setRefused('');
        try {
          await change('/members', { body: { firstName, lastName, email: email.trim(), role, creditorId: partner ? creditorId : undefined } });
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 409) throw error;
          const holder = (error.body as { holder?: string } | null)?.holder;
          return setRefused(
            holder
              ? `Le rôle ${ROLE_LABELS[role]} est unique et déjà attribué à ${fullName(holder)}. Retirez-le d’abord à son titulaire.`
              : 'Cette adresse est déjà utilisée par un compte.',
          );
        }
        toast({ message: partner ? 'Invitation envoyée.' : 'Compte créé : l’invitation part dès que la boîte existe.' });
        leave();
      },
    });
  return (
    <FormPage
      foot={
        <>
          {!!refused && <Notice tone="danger" text={refused} />}
          <Button icon="send" label="Envoyer l’invitation" disabled={!valid} onPress={submit} />
        </>
      }
    >
      <ForDirector />
      <Card>
        <Field label="Prénom" value={firstName} maxLength={80} onChangeText={setFirstName} />
        <Field label="Nom" value={lastName} maxLength={80} onChangeText={setLastName} />
        <Select
          label="Rôle"
          value={role}
          // No creditor account without access to the creditors: the Developer, with their administrative delegation.
          options={[...STAFF, ...(creditors.length > 0 ? (['CREDITOR'] as const) : [])].map((value) => ({ value, label: ROLE_LABELS[value] }))}
          onChange={setRole}
        />
        {partner && (
          <Select
            label="Créancier"
            value={creditorId}
            placeholder="Choisir un créancier"
            options={creditors.map((item) => ({ value: item.id, label: companyName(item.name) }))}
            onChange={setCreditorId}
          />
        )}
        <Field
          label={partner ? 'Adresse e-mail' : 'Adresse professionnelle'}
          value={email}
          placeholder={partner ? 'nom@entreprise.fr' : 'initiales@legarec.fr'}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          help={
            partner
              ? 'Adresse de l’interlocuteur chez le créancier.'
              : 'Adresse @legarec.fr. Initiales en double : ajoutez la deuxième lettre du nom (cla@). La boîte est demandée au Développeur.'
          }
          error={touched && email.trim() ? problem : undefined}
          onBlur={() => setTouched(true)}
          onChangeText={setEmail}
        />
      </Card>
    </FormPage>
  );
}
