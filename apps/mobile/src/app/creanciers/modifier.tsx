import {
  companyName,
  creditorChanges,
  creditorChoices,
  creditorEdits,
  creditorFile,
  formatDate,
  fullName,
  isValidSiren,
  newCreditor,
  sirenGroups,
  type CreditorFile,
} from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { AccountCard } from '../../features/creditors/AccountCard';
import { ContactFields, EMPTY_CONTACT, errorsOf, IdentityFields, type ContactText, type Errors, type Identity } from '../../features/creditors/IdentityFields';
import { asMandate, asText, percentOf, type MandateText } from '../../features/creditors/mandate';
import { MandateFields } from '../../features/creditors/MandateFields';
import { MandateTerms, MandateVersions } from '../../features/creditors/MandateTerms';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { useUnsaved } from '../../lib/unsaved';
import { Sheet, failureText, useConfirm, useToast } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { Toggle } from '../../ui/forms';
import { Button, Card, Failure, Loading, Notice, Txt } from '../../ui/kit';

const contactsOf = (file: CreditorFile): ContactText[] => (file.contacts.length ? file.contacts : [{ ...EMPTY_CONTACT, isMain: true }]);
const digits = (siren: string) => siren.replace(/\s/gu, '');

export default function ChangeCreditorPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const choices = useApi(creditorChoices, '/creditors/choices');
  const file = useApi(creditorFile, `/creditors/${encodeURIComponent(id)}/file`);
  const error = choices.error ?? file.error;
  if (choices.data && file.data) return <Change key={file.data.id} file={file.data} managers={choices.data.managers} />;
  if (!error) return <Loading />;
  const retry = () => {
    void choices.refetch();
    void file.refetch();
  };
  return <Failure error={error} onRetry={retry} />;
}

function Change({ file, managers }: { file: CreditorFile; managers: { id: string; name: string }[] }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  /** What the screen was opened with, or has been told of since. */
  const [base, setBase] = useState(file);
  const [siren, setSiren] = useState(sirenGroups(file.siren));
  const [identity, setIdentity] = useState<Identity>(file.identity);
  const [contacts, setContacts] = useState(() => contactsOf(file));
  const [amending, setAmending] = useState<MandateText | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const path = `/creditors/${file.id}`;
  const last = file.mandates[0];
  const current = file.mandates.find((mandate) => mandate.state === 'CURRENT');
  const name = companyName(file.identity.name, file.identity.legalName);
  const typed = JSON.stringify([digits(siren), identity, contacts]);
  const same = (other: CreditorFile) => typed === JSON.stringify([digits(other.siren), other.identity, contactsOf(other)]);
  const load = (from: CreditorFile) => {
    setBase(from);
    setSiren(sirenGroups(from.siren));
    setIdentity(from.identity);
    setContacts(contactsOf(from));
  };
  const dirty = !same(file);
  if (file.version !== base.version && (same(base) || !dirty)) load(file);
  // Changed by someone else meanwhile: what is typed stays, and is not recorded over it unknowingly.
  const stale = file.version !== base.version && dirty && !same(base);
  const edits = creditorEdits({ siren: base.siren, identity: base.identity, contacts: contactsOf(base) }, { siren, identity, contacts });
  useUnsaved(dirty);
  const moved = (error: unknown) => {
    if (!(error instanceof ApiError) || error.status !== 409) return false;
    toast({ message: 'Cette fiche a changé entre-temps : vérifiez-la avant de recommencer. Rien n’a été enregistré.', tone: 'danger' });
    return true;
  };
  const renumbered = digits(siren) !== digits(base.siren);
  const save = async () => {
    // The SIREN is checked when it changes only: one recorded before the check stays as it is (06/12/2026).
    const schema = renumbered ? newCreditor.pick({ siren: true, identity: true, contacts: true }) : creditorChanges.omit({ version: true });
    const parsed = schema.safeParse({ siren, identity, contacts });
    setErrors(parsed.success ? {} : errorsOf(parsed.error.issues));
    if (!parsed.success) return toast({ tone: 'danger', message: 'Des champs sont à corriger avant d’enregistrer.' });
    setSaving(true);
    try {
      await change(path, { method: 'PUT', body: { version: base.version, ...parsed.data } });
      const before = creditorChanges.omit({ version: true }).safeParse({ siren: base.siren, identity: base.identity, contacts: base.contacts });
      const giveBack = () =>
        change(path, { method: 'PUT', body: { version: base.version + 1, ...before.data } }).catch((error: unknown) =>
          toast({ tone: 'danger', message: failureText(error) }),
        );
      toast({
        message: `Fiche de ${companyName(parsed.data.identity.name, parsed.data.identity.legalName)} enregistrée.`,
        undo: before.success ? () => void giveBack() : undefined,
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'SIREN_TAKEN') {
        setErrors({ siren: 'Un créancier porte déjà ce SIREN.' });
        toast({ message: 'Un créancier porte déjà ce SIREN. Rien n’a été enregistré.', tone: 'danger' });
      } else if (!moved(error)) toast({ message: failureText(error), tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };
  const amend = () => {
    if (!amending || !last) return;
    const parsed = newCreditor.pick({ mandate: true }).safeParse({ mandate: asMandate(amending) });
    const found: Errors = parsed.success ? {} : errorsOf(parsed.error.issues);
    if (parsed.success && parsed.data.mandate.startsOn <= last.startsOn) found['mandate.startsOn'] = 'La date d’effet doit suivre celle du mandat modifié.';
    setErrors(found);
    if (!parsed.success || Object.keys(found).length) return;
    const { mandate } = parsed.data;
    confirm({
      title: 'Enregistrer cet avenant ?',
      body: 'Les dossiers ouverts à partir de la date d’effet suivent les nouvelles conditions. Les dossiers en cours gardent les leurs.',
      details: [
        { k: 'Créancier', v: name },
        { k: 'Date d’effet', v: formatDate(mandate.startsOn) },
        { k: 'Honoraires amiable', v: `${percentOf(last.amicableRateBp)} % → ${percentOf(mandate.amicableRateBp)} % HT` },
        { k: 'Honoraires judiciaire', v: `${percentOf(last.litigationRateBp)} % → ${percentOf(mandate.litigationRateBp)} % HT` },
        { k: 'Dossiers inchangés', v: String(file.openCases) },
        { k: 'Document', v: 'À déposer' },
      ],
      confirmLabel: 'Enregistrer l’avenant',
      onConfirm: async () => {
        try {
          await change(`${path}/amendments`, { body: { amends: last.id, mandate } });
        } catch (error) {
          if (!moved(error)) throw error;
          return;
        }
        setAmending(null);
        toast({ message: 'Avenant enregistré.' });
      },
    });
  };
  return (
    <FormPage
      foot={
        dirty ? (
          <>
            {edits.length > 0 && <Txt kind="small">{`Non enregistré : ${edits.join(', ')}`}</Txt>}
            <Button label="Enregistrer" busy={saving} disabled={stale} onPress={() => void save()} />
            <Button
              look="secondary"
              label="Annuler les modifications"
              disabled={saving}
              onPress={() => {
                load(file);
                setErrors({});
              }}
            />
          </>
        ) : (
          <Txt kind="small">Aucune modification à enregistrer.</Txt>
        )
      }
    >
      <Txt kind="title">{name}</Txt>
      {stale && (
        <>
          <Notice
            tone="warning"
            title="Cette fiche a changé"
            text={`${file.updatedBy ? fullName(file.updatedBy) : 'Quelqu’un'} l’a modifiée (${file.updatedAt.toLowerCase()}). Rechargez avant d’enregistrer : votre saisie reste à l’écran.`}
          />
          <Button look="secondary" icon="refresh" label="Recharger" onPress={() => setBase(file)} />
        </>
      )}
      {current && !current.hasContract && (
        <Notice
          tone="warning"
          title="Convention signée à déposer"
          text={`Le mandat est actif depuis le ${formatDate(current.startsOn)} sans convention signée.`}
        />
      )}
      <Card title="1. Identité">
        <IdentityFields
          value={identity}
          onChange={setIdentity}
          errors={errors}
          managers={managers}
          siren={{
            value: siren,
            help: 'À corriger seulement s’il a été mal saisi : il figure sur les courriers et les factures',
            problem: renumbered && digits(siren).length === 9 && !isValidSiren(siren) ? 'Ce SIREN n’est pas valide : vérifiez les chiffres.' : undefined,
            onChange: setSiren,
          }}
        />
      </Card>
      <Card title="2. Interlocuteurs">
        <Txt kind="small">Le principal reçoit les relevés, les factures et les demandes d’accord.</Txt>
        <ContactFields value={contacts} onChange={setContacts} errors={errors} />
      </Card>
      <Card title="3. Mandat">
        <Txt kind="small">Les conditions ne se corrigent que par un avenant daté.</Txt>
        {current ? (
          <MandateTerms mandate={current} />
        ) : (
          <Notice tone="warning" title="Aucun mandat actif" text="Aucun dossier ne s’ouvre tant qu’aucun mandat n’est en vigueur." />
        )}
        {last && <Button look="secondary" label="Préparer un avenant" onPress={() => setAmending({ ...asText(last), startsOn: '', endsOn: '' })} />}
        <MandateVersions versions={file.mandates} />
      </Card>
      <AccountCard file={file} onMoved={moved} />
      <Card title="5. Espace créancier">
        <Toggle
          label="Accès à partenaires.legarec.fr"
          description="Les comptes s’invitent ensuite depuis Équipe."
          value={identity.portalEnabled}
          onChange={(portalEnabled) => setIdentity({ ...identity, portalEnabled })}
        />
      </Card>
      {amending && (
        <Sheet
          title="Avenant au mandat"
          description={name}
          onClose={() => {
            setAmending(null);
            setErrors({});
          }}
          foot={<Button label="Enregistrer l’avenant" onPress={amend} />}
        >
          <MandateFields value={amending} onChange={setAmending} errors={errors} former={last} />
        </Sheet>
      )}
    </FormPage>
  );
}
