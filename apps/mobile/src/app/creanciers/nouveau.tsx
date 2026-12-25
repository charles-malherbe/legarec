import {
  bankAccountForm,
  companyName,
  creditorChoices,
  creditorCreated,
  directs,
  formatCents,
  formatDate,
  fullName,
  ibanGroups,
  isValidSiren,
  newCreditor,
  sirenGroups,
  todayInParis,
} from '@legarec/contracts';
import { vatNumberOf } from '@legarec/platform/publicData';
import { router } from 'expo-router';
import { useState } from 'react';
import type { z } from 'zod';
import { ContactFields, EMPTY_CONTACT, EMPTY_IDENTITY, errorsOf, IdentityFields, type ContactText, type Errors } from '../../features/creditors/IdentityFields';
import { asMandate, EMPTY_MANDATE, percentOf } from '../../features/creditors/mandate';
import { MandateFields } from '../../features/creditors/MandateFields';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { counted } from '../../lib/groups';
import { useUser } from '../../lib/session';
import { useConfirm, useToast } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { Toggle } from '../../ui/forms';
import { Button, Card, Failure, Field, Notice, PageOutline, Txt } from '../../ui/kit';

export default function NewCreditorPage() {
  const { data, error, refetch } = useApi(creditorChoices, '/creditors/choices');
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <PageOutline />;
  return <Form choices={data} />;
}

function Form({ choices }: { choices: z.infer<typeof creditorChoices> }) {
  const user = useUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [siren, setSiren] = useState('');
  const [identity, setIdentity] = useState(EMPTY_IDENTITY);
  const [contacts, setContacts] = useState<ContactText[]>([{ ...EMPTY_CONTACT, isMain: true }]);
  // In force from today unless said otherwise (03/12/2026).
  const [mandate, setMandate] = useState(() => ({ ...EMPTY_MANDATE, startsOn: todayInParis(), amicableRate: percentOf(choices.defaults.amicableRateBp) }));
  const [account, setAccount] = useState({ holder: '', iban: '', bic: '' });
  const [errors, setErrors] = useState<Errors>({});
  const bankAccess = choices.bankAccess === 'EDIT';
  // The holder follows the legal name by itself: an account is typed once its IBAN or BIC is.
  const typed = bankAccess && !!(account.iban || account.bic);
  const submit = () => {
    const parsed = newCreditor.safeParse({ siren, identity, contacts, mandate: asMandate(mandate) });
    const bank = bankAccountForm.safeParse(account);
    const found = {
      ...(parsed.success ? {} : errorsOf(parsed.error.issues)),
      ...(typed && !bank.success ? errorsOf(bank.error.issues, 'account.') : {}),
    };
    setErrors(found);
    const wrong = Object.keys(found).length;
    if (!parsed.success || wrong) return toast({ tone: 'danger', message: `${counted(wrong, 'champ')} à corriger avant d’enregistrer.` });
    const { data } = parsed;
    const name = companyName(data.identity.name, data.identity.legalName);
    confirm({
      title: 'Créer ce créancier ?',
      body: 'Le mandat s’applique aux dossiers ouverts à partir de sa date d’effet. Sans convention signée, la fiche affiche une alerte.',
      details: [
        { k: 'Créancier', v: `${name} · SIREN ${sirenGroups(data.siren)}` },
        {
          k: 'Mandat',
          v: data.mandate.endsOn
            ? `Du ${formatDate(data.mandate.startsOn)} au ${formatDate(data.mandate.endsOn)}`
            : `Dès le ${formatDate(data.mandate.startsOn)}`,
        },
        { k: 'Honoraires', v: `${percentOf(data.mandate.amicableRateBp)} % HT, ${percentOf(data.mandate.litigationRateBp)} % HT en judiciaire` },
        { k: 'Frais d’ouverture', v: `${formatCents(data.mandate.openingFeeCents)} HT par dossier` },
        { k: 'Échéancier sans accord', v: `${data.mandate.planMonthsWithoutConsent} mois` },
        { k: 'Convention', v: 'À déposer' },
        { k: 'Compte', v: typed ? `•••• ${account.iban.replace(/\s/gu, '').slice(-4)}, à confirmer par un autre collaborateur` : 'À saisir' },
        ...(typed && !directs(user.role) ? [{ k: 'Compte, pour le compte de', v: `${fullName(user.directorName)}, Directeur` }] : []),
      ],
      confirmLabel: 'Créer le créancier',
      onConfirm: async () => {
        let id: string;
        try {
          ({ id } = await change('/creditors', { body: data, schema: creditorCreated }));
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 409) throw error;
          setErrors({ siren: 'Un créancier porte déjà ce SIREN.' });
          return toast({ message: 'Un créancier porte déjà ce SIREN.', tone: 'danger' });
        }
        // Recorded by itself: it needs a right of its own.
        const kept =
          !typed ||
          (await change(`/creditors/${id}/bank-accounts`, { body: { replaces: null, account: bank.data } }).then(
            () => true,
            () => false,
          ));
        toast(kept ? { message: `${name} créé.` } : { message: `${name} créé. Le compte n’a pas été enregistré : saisissez-le de nouveau.`, tone: 'danger' });
        router.replace({ pathname: '/creanciers/[id]', params: { id } });
      },
    });
  };
  const digits = siren.replace(/\s/gu, '');
  return (
    <FormPage foot={<Button label="Créer le créancier" onPress={submit} />}>
      <Card title="1. Identité">
        <Txt kind="small">Reprise sur les courriers, les factures et dans l’espace créancier.</Txt>
        <IdentityFields
          value={identity}
          onChange={(next) => {
            // The account of the creditor is in its legal name, until typed otherwise.
            if (!account.holder || account.holder === identity.legalName) setAccount({ ...account, holder: next.legalName });
            setIdentity(next);
          }}
          errors={errors}
          managers={choices.managers}
          siren={{
            value: siren,
            help: 'Commencez par lui : le répertoire Sirene remplit le reste',
            problem: digits.length === 9 && !isValidSiren(siren) ? 'Ce SIREN n’est pas valide : vérifiez les chiffres.' : undefined,
            onChange: (value) => {
              // The VAT number follows the SIREN until it is typed by hand.
              if (!identity.vatNumber || identity.vatNumber === vatNumberOf(siren)) setIdentity({ ...identity, vatNumber: vatNumberOf(value) });
              setSiren(value);
            },
          }}
        />
      </Card>
      <Card title="2. Interlocuteurs">
        <Txt kind="small">Le principal reçoit les relevés, les factures et les demandes d’accord.</Txt>
        <ContactFields value={contacts} onChange={setContacts} errors={errors} />
      </Card>
      <Card title="3. Mandat">
        <MandateFields value={mandate} onChange={setMandate} errors={errors} />
      </Card>
      <Card title="4. Compte de reversement">
        {bankAccess ? (
          <>
            <Txt kind="small">Facultatif ici : il peut être saisi plus tard. IBAN chiffré.</Txt>
            <Field
              label="Titulaire"
              value={account.holder}
              error={errors['account.holder']}
              autoCorrect={false}
              onChangeText={(holder) => setAccount({ ...account, holder })}
            />
            <Field
              label="IBAN"
              value={account.iban}
              error={errors['account.iban']}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              onChangeText={(iban) => setAccount({ ...account, iban: ibanGroups(iban) })}
            />
            <Field
              label="BIC"
              value={account.bic}
              error={errors['account.bic']}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              onChangeText={(bic) => setAccount({ ...account, bic: bic.replace(/\s/gu, '').toUpperCase() })}
            />
          </>
        ) : (
          <Notice tone="neutral" title="Réservé au Directeur" text="La délégation administrative a été retirée. Le Directeur saisit ce compte." />
        )}
      </Card>
      <Card title="5. Espace créancier">
        <Toggle
          label="Accès à partenaires.legarec.fr"
          description="Les comptes s’invitent ensuite depuis Équipe."
          value={identity.portalEnabled}
          onChange={(portalEnabled) => setIdentity({ ...identity, portalEnabled })}
        />
      </Card>
    </FormPage>
  );
}
