import {
  askedTopic,
  checkCoordinate,
  companyName,
  CREDITOR_REQUEST_TOPICS,
  creditorRequestBody,
  DEBTOR_KIND_LABELS,
  debtorCorrection,
  debtorDetails,
  formatPhone,
  siretText,
  SOURCE_LABELS,
  TYPED_SOURCES,
  type AskedTopic,
  type CaseDetail,
} from '@legarec/contracts';
import { useState } from 'react';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { failureText, Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Select, Toggle } from '../../ui/forms';
import { Button, Field, Notice, Problem, Txt } from '../../ui/kit';
import { LEAVE } from '../../lib/unsaved';
import { Sirene } from '../Sirene';
import { caseOf, issuesOf, type SheetProps } from './shared';

type Kind = 'EMAIL' | 'PHONE';
const LABELS: Record<Kind, readonly string[]> = {
  PHONE: ['Mobile', 'Standard', 'Ligne directe', 'Comptabilité'],
  EMAIL: ['Comptabilité', 'Direction', 'Contact', 'Autre'],
};
export function AddContactSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const toast = useToast();
  const [kind, setKind] = useState<Kind>('PHONE');
  const [value, setValue] = useState('');
  const [label, setLabel] = useState(LABELS.PHONE[0]!);
  const [source, setSource] = useState<(typeof TYPED_SOURCES)[number]>('CALL');
  const [primary, setPrimary] = useState(false);
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const known = data.contacts.filter((item) => item.kind === kind).map((item) => ({ ...item, status: 'NEW' as const, note: '' }));
  const error = checkCoordinate(kind, value, known, null);
  const save = async () => {
    setTried(true);
    setFailed('');
    if (error) return;
    setBusy(true);
    try {
      await change(`/cases/${data.id}/coordinates`, {
        body: { kind, label, value: kind === 'PHONE' ? formatPhone(value).replace(/\s/gu, '') : value.trim(), primary, replaces: null, source },
      });
      toast({ message: 'Contact ajouté au dossier.' });
      onClose();
    } catch (failure) {
      setFailed(failure instanceof ApiError && failure.code === 'COORDINATE_EXISTS' ? 'Ce contact est déjà dans le dossier.' : failureText(failure));
      setBusy(false);
    }
  };
  return (
    <Sheet title="Ajouter un contact" busy={busy} onClose={onClose} foot={<Button label="Ajouter" busy={busy} onPress={() => void save()} />}>
      <Select
        label="Moyen de contact"
        value={kind}
        options={[
          { value: 'PHONE', label: 'Téléphone' },
          { value: 'EMAIL', label: 'E-mail' },
        ]}
        onChange={(next) => {
          setKind(next);
          setValue('');
          setLabel(LABELS[next][0]!);
          setTried(false);
        }}
      />
      <Field
        label={kind === 'PHONE' ? 'Numéro' : 'Adresse e-mail'}
        keyboardType={kind === 'PHONE' ? 'phone-pad' : 'email-address'}
        autoCapitalize="none"
        autoCorrect={false}
        value={value}
        error={tried && error ? error : undefined}
        onChangeText={setValue}
      />
      <Select label="Type" value={label} options={LABELS[kind].map((item) => ({ value: item, label: item }))} onChange={setLabel} />
      <Select label="Origine" value={source} options={TYPED_SOURCES.map((id) => ({ value: id, label: SOURCE_LABELS[id] }))} onChange={setSource} />
      <Toggle label="En faire le contact par défaut" value={primary} onChange={setPrimary} />
      {!!failed && <Problem text={failed} />}
    </Sheet>
  );
}

/** Why nothing was asked, in the words of the web portal. */
const REFUSALS: Record<string, string> = {
  NO_CREDITOR_ACCOUNT: 'le créancier n’a plus aucun compte actif dans son espace',
  NO_CREDITOR_CONTACT: 'le créancier n’a ni compte actif dans son espace, ni contact principal avec une adresse e-mail',
  CHANGED: 'les comptes de l’espace créancier ou son contact principal ont changé : rouvrez le dossier',
  CASE_CLOSED: 'le dossier est clos',
};
/** The request waits in the space of the creditor; without any account there, it leaves by e-mail to its main contact (question 351). */
export function CreditorRequestSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [topic, setTopic] = useState<AskedTopic>('MISSING_ATTACHMENT');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [refusal, setRefusal] = useState('');
  const accounts = data.creditorAccounts;
  const contact = accounts === 0 ? data.creditorContact : null;
  const count = `${accounts} compte${accounts > 1 ? 's' : ''} actif${accounts > 1 ? 's' : ''}`;
  const recipient = contact ? `${contact.name} (${contact.email}), contact principal` : `Espace créancier · ${count}`;
  if (accounts === 0 && !contact)
    return (
      <Sheet title="Demander au créancier" onClose={onClose}>
        <Notice
          tone="warning"
          text="Le créancier n’a ni compte actif dans son espace, ni contact principal avec une adresse e-mail : personne ne pourrait lire la demande. Ajoutez son contact principal depuis sa fiche, ou appelez-le."
        />
      </Sheet>
    );
  const send = () => {
    const parsed = creditorRequestBody.shape.text.safeParse(text);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    setRefusal('');
    confirm({
      title: 'Envoyer cette demande au créancier ?',
      body: contact
        ? 'Le créancier n’a aucun compte actif dans son espace : la demande part par e-mail à son contact principal, avec le message et la référence du dossier, sans lien. L’envoi est ajouté à l’historique du dossier.'
        : 'Elle attend dans l’onglet « Demandes » de son espace, où il vous répond. Chaque compte actif de cet espace en est averti par e-mail, sans le contenu de la demande ; l’envoi est ajouté à l’historique du dossier.',
      confirmLabel: 'Envoyer la demande',
      details: [
        { k: 'Créancier', v: companyName(data.creditor) },
        { k: 'Destinataire', v: recipient },
        { k: 'Dossier', v: caseOf(data) },
        { k: 'Demande', v: CREDITOR_REQUEST_TOPICS[topic] },
        { k: 'Message', v: text.trim().slice(0, 120) },
      ],
      onConfirm: async () => {
        try {
          await change(`/cases/${data.id}/creditor-requests`, { body: { topic, text, accounts, ...(contact ? { contact: contact.id } : {}) } });
        } catch (failure) {
          const reason = failure instanceof ApiError && failure.status === 409 ? REFUSALS[failure.code ?? ''] : undefined;
          if (!reason) throw failure;
          return setRefusal(reason);
        }
        toast({ message: contact ? 'Demande envoyée par e-mail au contact principal du créancier.' : 'Demande envoyée dans l’espace du créancier.' });
        onClose();
      },
    });
  };
  return (
    <Sheet
      title="Demander au créancier"
      description={`${companyName(data.creditor)} · dossier ${data.reference}`}
      onClose={onClose}
      foot={<Button icon="send" label="Envoyer la demande" onPress={send} />}
    >
      <Select
        label="Demande"
        value={topic}
        options={askedTopic.options.map((value) => ({ value, label: CREDITOR_REQUEST_TOPICS[value] }))}
        onChange={setTopic}
      />
      <Field label="Destinataire" value={recipient} editable={false} />
      {contact && <Notice tone="info" text="La demande part par e-mail, message compris : n’y écrivez que le nécessaire sur le débiteur." />}
      <Field label="Message" multiline value={text} error={error} onChangeText={setText} />
      {!!refusal && <Notice tone="danger" text={`La demande n’est pas partie : ${refusal}.`} />}
    </Sheet>
  );
}

type Details = NonNullable<CaseDetail['correctable']>['details'];
const DETAIL_LABELS: Record<keyof Details, string> = {
  siret: 'SIRET',
  address: 'Adresse',
  postalCode: 'Code postal',
  city: 'Ville',
  contactName: 'Interlocuteur',
  contactTitle: 'Fonction',
};
/** The name and the kind change in all the cases of the debtor (question 138); the rest, in this one. */
export function DebtorSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const known = data.correctable!;
  const [name, setName] = useState(known.name);
  const [kind, setKind] = useState(known.kind);
  const [details, setDetails] = useState<Details>({ ...known.details, siret: siretText(known.details.siret) });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const individual = kind === 'INDIVIDUAL';
  // A debtor with a SIREN is never an individual.
  const kinds = (Object.keys(DEBTOR_KIND_LABELS) as (typeof kind)[]).filter((option) => !known.hasSiren || option !== 'INDIVIDUAL');
  const submit = () => {
    const identity = debtorCorrection.safeParse({ kind, name, seen: known.name });
    const place = debtorDetails.safeParse({ ...details, siret: individual ? '' : details.siret });
    const missing = !individual && place.success && !place.data.siret ? { siret: 'Indiquez le SIRET (14 chiffres).' } : null;
    if (!identity.success || !place.success || missing)
      return setErrors({ ...(identity.success ? {} : issuesOf(identity.error)), ...(place.success ? {} : issuesOf(place.error)), ...missing });
    setErrors({});
    const renamed = identity.data.name !== known.name || identity.data.kind !== known.kind;
    const typed = (key: keyof Details) => (key === 'siret' ? place.data.siret.replace(/\s/gu, '') : place.data[key].trim());
    const moved = (Object.keys(DETAIL_LABELS) as (keyof Details)[]).filter((key) => typed(key) !== known.details[key]);
    if (!renamed && !moved.length) return onClose();
    confirm({
      title: 'Modifier le débiteur ?',
      body: renamed
        ? 'Le nom et le type changent dans tous les dossiers de ce débiteur, chez tous les créanciers ; le SIRET, l’adresse et l’interlocuteur, dans ce dossier. La modification est notée dans le journal d’audit.'
        : 'Le SIRET, l’adresse et l’interlocuteur changent dans ce dossier. La modification est notée dans le journal d’audit.',
      confirmLabel: 'Modifier le débiteur',
      details: [
        ...(renamed
          ? [
              { k: 'Ancien nom', v: known.name },
              { k: 'Nouveau nom', v: identity.data.name },
              { k: 'Type', v: DEBTOR_KIND_LABELS[identity.data.kind] },
            ]
          : []),
        ...moved.map((key) => ({ k: DETAIL_LABELS[key], v: (key === 'siret' ? siretText(place.data.siret) : typed(key)) || '—' })),
      ],
      onConfirm: async () => {
        try {
          if (renamed) await change(`/cases/${data.id}/debtor`, { method: 'PUT', body: identity.data });
          if (moved.length) await change(`/cases/${data.id}/debtor-details`, { method: 'PUT', body: place.data });
        } catch (failure) {
          if (failure instanceof ApiError && failure.status === 409)
            return toast({ message: 'Le débiteur vient d’être modifié : vérifiez son nom avant de le modifier.', tone: 'danger' });
          if (!(failure instanceof ApiError) || failure.status !== 422) throw failure;
          return setErrors({ siret: 'Ce SIRET n’appartient pas à l’entreprise du débiteur (son SIREN est déjà connu).' });
        }
        toast({ message: 'Débiteur modifié.' });
        onClose();
      },
    });
  };
  const keys = Object.keys(DETAIL_LABELS) as (keyof Details)[];
  const bare = (key: keyof Details, value: string) => (key === 'siret' ? value.replace(/\s/gu, '') : value.trim());
  const dirty =
    name.trim() !== known.name ||
    kind !== known.kind ||
    keys.some((key) => (key !== 'siret' || !individual) && bare(key, details[key]) !== bare(key, known.details[key]));
  const field = (key: keyof Details) => (
    <Field
      label={key === 'contactName' || key === 'contactTitle' ? `${DETAIL_LABELS[key]} (facultatif)` : DETAIL_LABELS[key]}
      keyboardType={key === 'siret' || key === 'postalCode' ? 'number-pad' : 'default'}
      autoComplete="off"
      autoCorrect={false}
      value={details[key]}
      error={errors[key]}
      onChangeText={(value) => setDetails((current) => ({ ...current, [key]: value }))}
    />
  );
  return (
    <Sheet
      title="Modifier le débiteur"
      description={`Dossier ${data.reference}`}
      onClose={() => (dirty ? confirm({ ...LEAVE, onConfirm: onClose }) : onClose())}
      foot={
        <>
          {Object.values(errors).some(Boolean) && <Problem text="Des champs sont à corriger." />}
          <Button label="Modifier le débiteur" disabled={!dirty} onPress={submit} />
        </>
      }
    >
      <Txt kind="strong">Dans tous ses dossiers</Txt>
      <Txt kind="small">Le nom et le type changent chez tous les créanciers.</Txt>
      <Field label="Nom du débiteur" autoComplete="off" autoCorrect={false} value={name} error={errors.name} onChangeText={setName} />
      <Select
        label="Type de débiteur"
        value={kind}
        error={errors.kind}
        options={kinds.map((value) => ({ value, label: DEBTOR_KIND_LABELS[value] }))}
        onChange={setKind}
      />
      <Txt kind="strong">Dans ce dossier seulement</Txt>
      {!individual && field('siret')}
      {!individual && (
        <Sirene
          number={details.siret}
          useLabel="Reprendre le SIRET et l’adresse du siège"
          onUse={(record) =>
            setDetails((current) => ({
              ...current,
              siret: siretText(record.siret),
              address: record.line,
              postalCode: record.postalCode,
              city: record.city,
            }))
          }
        />
      )}
      {field('address')}
      {field('postalCode')}
      {field('city')}
      {field('contactName')}
      {field('contactTitle')}
    </Sheet>
  );
}
