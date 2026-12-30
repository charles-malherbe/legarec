import {
  companyName,
  creditorChoices,
  creditorCreated,
  creditorFile,
  formatCents,
  formatDate,
  fullName,
  ibanGroups,
  isValidIban,
  isValidSiren,
  creditorChanges,
  creditorEdits,
  newCreditor,
  sirenGroups,
  todayInParis,
  type CreditorFile,
  directs,
  creditorPath,
  nameKept,
} from '@legarec/contracts';
import {
  Alerte,
  Badge,
  Bouton,
  Carte,
  Case,
  Champ,
  ChampChoix,
  ChampAdresse,
  ChampTelephone,
  EtatListe,
  FicheSirene,
  PageHeader,
  useConfirm,
  useToast,
  ChampEmail,
  BoutonRadio,
  GroupeRadio,
} from '@legarec/ui';
import { checkEmail } from '../../app/emailCheck';
import { vatNumberOf } from '@legarec/platform';
import layout from '@legarec/ui/layout.module.css';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ApiError } from '../../app/api';
import { useKnownAddress } from '../../app/address';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { focusFirstError, useUnsaved } from '../../shared/unsaved';
import { AccessDenied } from '../error/ErrorPage';
import { AccountCard } from './AccountCard';
import { asMandate, asText, EMPTY_MANDATE, MandateFields, MandateVersions, percentOf, type MandateText } from './MandateFields';
import { MandateTerms } from './MandateTerms';
import css from './CreditorForm.module.css';

const EMPTY_IDENTITY = {
  legalName: '',
  name: '',
  sector: '',
  vatNumber: '',
  address: '',
  postalCode: '',
  city: '',
  managerId: null as string | null,
  portalEnabled: true,
};
const EMPTY_CONTACT = { name: '', title: '', email: '', phone: '', isMain: false };
const EMPTY_ACCOUNT = { holder: '', iban: '', bic: '' };
type Identity = typeof EMPTY_IDENTITY;
type Contact = typeof EMPTY_CONTACT;
type Errors = Record<string, string>;
const contactsOf = (file: CreditorFile): Contact[] => (file.contacts.length ? file.contacts : [{ ...EMPTY_CONTACT, isMain: true }]);
const errorsOf = (issues: readonly { path: readonly PropertyKey[]; message: string }[]): Errors =>
  Object.fromEntries(issues.map((issue) => [issue.path.map(String).join('.'), issue.message]));

export function CreditorFormPage() {
  const { id } = useParams();
  const user = useCurrentUser();
  const allowed = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  const choices = useApi(creditorChoices, '/creditors/choices', { enabled: allowed });
  const file = useApi(creditorFile, `/creditors/${id}/file`, { enabled: allowed && !!id });
  useKnownAddress(id, file.data && creditorPath(file.data), { path: (key) => `/creditors/${key}/file`, data: file.data });
  if (!allowed) return <AccessDenied />;
  const error = choices.error ?? file.error;
  if (!choices.data || (id && !file.data))
    return (
      <div className={layout.card}>
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void Promise.all([choices.refetch(), ...(id ? [file.refetch()] : [])])} />
      </div>
    );
  return id && file.data ? (
    <Change key={file.data.id} file={file.data} managers={choices.data.managers} />
  ) : (
    <Create managers={choices.data.managers} bankAccess={choices.data.bankAccess === 'EDIT'} rate={choices.data.defaults.amicableRateBp} />
  );
}

// ---------------------------------------------------------------- Fields shared by both screens

function IdentityFields({
  value,
  onChange,
  errors,
  managers,
  siren,
}: {
  value: Identity;
  onChange: (value: Identity) => void;
  errors: Errors;
  managers: { id: string; name: string }[];
  siren: { value: string; onChange?: (value: string) => void; problem?: string; help?: string };
}) {
  const set = (key: keyof Identity) => (next: string) => onChange({ ...value, [key]: next });
  const field = (key: Exclude<keyof Identity, 'managerId' | 'portalEnabled'>, label: string, more: Partial<Parameters<typeof Champ>[0]> = {}) => (
    <Champ label={label} value={value[key]} error={errors[`identity.${key}`]} onChange={set(key)} autocomplete="off" {...more} />
  );
  return (
    <div className={layout.form}>
      <Champ
        label="SIREN"
        required
        readOnly={!siren.onChange}
        mask="siren"
        placeholder="123 456 789"
        help={siren.help ?? (siren.onChange ? 'Commencez par lui : le répertoire Sirene remplit le reste' : undefined)}
        value={siren.value}
        error={errors.siren ?? siren.problem}
        onChange={siren.onChange}
        onBlur={() => siren.onChange?.(sirenGroups(siren.value))}
      />
      {siren.onChange && (
        <div className={css.wide}>
          <FicheSirene
            number={siren.value}
            onUse={(record) =>
              onChange({
                ...value,
                legalName: record.name,
                name: nameKept(value.name, record.name, value.legalName),
                vatNumber: record.vatNumber,
                // The sector is the official title of its main activity (NAF), when the register gives one (05/12/2026).
                sector: record.sector || value.sector,
                address: record.line,
                postalCode: record.postalCode,
                city: record.city,
              })
            }
          />
        </div>
      )}
      {field('legalName', 'Raison sociale', { required: true })}
      {field('name', 'Nom affiché', { required: true })}
      {field('sector', 'Secteur', { optional: true })}
      {field('vatNumber', 'N° de TVA', { optional: true, mask: 'vat', placeholder: 'FR 00 123 456 789', help: 'Calculé d’après le SIREN, modifiable' })}
      <ChampAdresse
        required
        value={{ address: value.address, postalCode: value.postalCode, city: value.city }}
        errors={{ address: errors['identity.address'], postalCode: errors['identity.postalCode'], city: errors['identity.city'] }}
        onChange={(next) => onChange({ ...value, ...next })}
      />
      <ChampChoix
        label="Gestionnaire du compte"
        optional
        help="Reçoit les messages du créancier"
        value={value.managerId ?? ''}
        error={errors['identity.managerId']}
        options={managers.map((manager) => ({ value: manager.id, label: fullName(manager.name) }))}
        onChange={(next) => onChange({ ...value, managerId: next || null })}
      />
    </div>
  );
}

function ContactFields({ value, onChange, errors }: { value: Contact[]; onChange: (value: Contact[]) => void; errors: Errors }) {
  const change = (index: number, some: Partial<Contact>) => onChange(value.map((item, position) => (position === index ? { ...item, ...some } : item)));
  return (
    <div className={layout.stack}>
      {errors.contacts && (
        <p role="alert" className={css.error}>
          {errors.contacts}
        </p>
      )}
      {value.map((contact, index) => {
        const rank = value.length > 1 ? `, interlocuteur ${index + 1}` : '';
        const field = (key: 'name' | 'title', label: string, more: Partial<Parameters<typeof Champ>[0]> = {}) => (
          <Champ
            label={`${label}${rank}`}
            value={contact[key]}
            error={errors[`contacts.${index}.${key}`]}
            autocomplete="off"
            onChange={(next) => change(index, { [key]: next })}
            {...more}
          />
        );
        return (
          <fieldset key={index} className={css.contact}>
            <legend className={layout.hidden}>Interlocuteur {index + 1}</legend>
            <div className={layout.form}>
              {field('name', 'Nom', { required: true })}
              {field('title', 'Fonction', { optional: true })}
              <ChampEmail
                label={`E-mail${rank}`}
                value={contact.email}
                error={errors[`contacts.${index}.email`]}
                autocomplete="off"
                required
                check={checkEmail}
                detailed
                onChange={(email) => change(index, { email })}
              />
              <ChampTelephone
                label={`Téléphone${rank}`}
                countries={['fr']}
                optional
                value={contact.phone}
                error={errors[`contacts.${index}.phone`]}
                onChange={(phone) => change(index, { phone })}
              />
            </div>
            <div className={layout.between}>
              <GroupeRadio
                label={`Interlocuteur principal : ${index + 1}`}
                value={contact.isMain ? 'main' : ''}
                onChange={() => onChange(value.map((item, position) => ({ ...item, isMain: position === index })))}
              >
                <label className={css.radio}>
                  <BoutonRadio value="main" />
                  Interlocuteur principal
                </label>
              </GroupeRadio>
              {value.length > 1 && (
                <Bouton
                  variant="ghost"
                  size="sm"
                  label="Retirer"
                  ariaLabel={`Retirer : ${contact.name ? fullName(contact.name) : `interlocuteur ${index + 1}`}`}
                  onPress={() => {
                    const rest = value.filter((_item, position) => position !== index);
                    onChange(rest.some((item) => item.isMain) ? rest : rest.map((item, position) => ({ ...item, isMain: position === 0 })));
                  }}
                />
              )}
            </div>
          </fieldset>
        );
      })}
      <div>
        <Bouton
          variant="secondary"
          size="sm"
          label="Ajouter un interlocuteur"
          disabled={value.length >= 20}
          onPress={() => onChange([...value, EMPTY_CONTACT])}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Creation

function Create({ managers, bankAccess, rate }: { managers: { id: string; name: string }[]; bankAccess: boolean; rate: number }) {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [siren, setSiren] = useState('');
  const [identity, setIdentity] = useState(EMPTY_IDENTITY);
  const [contacts, setContacts] = useState<Contact[]>([{ ...EMPTY_CONTACT, isMain: true }]);
  // In force from today unless said otherwise (03/12/2026).
  const [mandate, setMandate] = useState<MandateText>({ ...EMPTY_MANDATE, startsOn: todayInParis(), amicableRate: percentOf(rate) });
  const [account, setAccount] = useState(EMPTY_ACCOUNT);
  const [errors, setErrors] = useState<Errors>({});
  // The holder follows the legal name by itself: an account is typed once its IBAN or BIC is.
  const typed = bankAccess && (account.iban || account.bic);
  // What is still to type, said in the bar at the bottom while the form is filled (03/12/2026).
  const preview = newCreditor.safeParse({ siren, identity, contacts, mandate: asMandate(mandate) });
  const missing = preview.success ? 0 : new Set(preview.error.issues.map((issue) => issue.path.join('.'))).size;

  const submit = () => {
    const terms = asMandate(mandate);
    const parsed = newCreditor.safeParse({ siren, identity, contacts, mandate: terms });
    const found: Errors = parsed.success ? {} : errorsOf(parsed.error.issues);
    if (typed) {
      if (!account.holder.trim()) found['account.holder'] = 'Indiquez le titulaire.';
      if (!isValidIban(account.iban)) found['account.iban'] = 'Cet IBAN n’est pas valide.';
      if (!/^[A-Z]{6}[A-Z\d]{2}(?:[A-Z\d]{3})?$/u.test(account.bic.replace(/\s/gu, '').toUpperCase()))
        found['account.bic'] = 'Ce BIC n’est pas valide (8 ou 11 caractères).';
    }
    setErrors(found);
    if (!parsed.success || Object.keys(found).length) {
      // Straight to the first field to correct.
      requestAnimationFrame(() => document.querySelector<HTMLElement>('form[aria-label="Nouveau créancier"] [aria-invalid="true"]')?.focus());
      return;
    }
    const { data } = parsed;
    confirm({
      title: 'Créer ce créancier ?',
      body: 'Le mandat s’applique aux dossiers ouverts à partir de sa date d’effet. Sans convention signée, la fiche affiche une alerte.',
      details: [
        {
          k: 'Créancier',
          v: `${companyName(data.identity.name, data.identity.legalName)} · SIREN ${sirenGroups(data.siren)}`,
        },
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
          toast({ message: 'Un créancier porte déjà ce SIREN.', tone: 'danger' });
          return;
        }
        // Recorded by itself: it needs a right of its own.
        const kept = typed
          ? await change(`/creditors/${id}/bank-accounts`, { body: { replaces: null, account } }).then(
              () => true,
              () => false,
            )
          : true;
        toast(
          kept
            ? { message: `${companyName(data.identity.name, data.identity.legalName)} créé.` }
            : {
                message: `${companyName(data.identity.name, data.identity.legalName)} créé. Le compte n’a pas été enregistré : saisissez-le de nouveau.`,
                tone: 'danger',
              },
        );
        await navigate(kept ? `/creanciers/${id}` : `/creanciers/${id}/modifier`);
      },
    });
  };
  return (
    <form
      className={layout.stack}
      noValidate
      autoComplete="off"
      aria-label="Nouveau créancier"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <PageHeader title="Nouveau créancier" description="Fiche, contacts, mandat et compte bancaire" />
      <Carte title="1. Identité" info="Reprise sur les courriers, les factures et dans l’espace créancier">
        <IdentityFields
          value={identity}
          onChange={(next) => {
            // The account of the creditor is in its legal name, until typed otherwise.
            if (!account.holder || account.holder === identity.legalName) setAccount({ ...account, holder: next.legalName });
            setIdentity(next);
          }}
          errors={errors}
          managers={managers}
          siren={{
            value: siren,
            problem: /^\d{9}$/u.test(siren.replace(/\s/gu, '')) && !isValidSiren(siren) ? 'Ce SIREN n’est pas valide : vérifiez les chiffres.' : undefined,
            onChange: (value) => {
              // Follows the SIREN until it is typed by hand.
              if (!identity.vatNumber || identity.vatNumber === vatNumberOf(siren)) setIdentity({ ...identity, vatNumber: vatNumberOf(value) });
              setSiren(value);
            },
          }}
        />
      </Carte>
      <Carte title="2. Interlocuteurs" info="Le principal reçoit les relevés, les factures et les demandes d’accord">
        <ContactFields value={contacts} onChange={setContacts} errors={errors} />
      </Carte>
      <Carte title="3. Mandat" description="Conditions appliquées aux dossiers confiés" badge="Convention à déposer" badgeTone="warning">
        <MandateFields value={mandate} onChange={setMandate} errors={errors} />
      </Carte>
      <Carte title="4. Compte de reversement" info="Directeur et, par délégation, Responsable du recouvrement. IBAN chiffré.">
        {bankAccess ? (
          <div className={layout.form}>
            <Champ
              label="Titulaire"
              value={account.holder}
              error={errors['account.holder']}
              autocomplete="off"
              onChange={(holder) => setAccount({ ...account, holder })}
            />
            <Champ
              label="IBAN"
              mono
              mask="iban"
              value={account.iban}
              error={errors['account.iban']}
              placeholder="FR76 3000 6000 0112 3456 7890 189"
              help={isValidIban(account.iban) ? 'IBAN valide' : undefined}
              onChange={(iban) => setAccount({ ...account, iban: ibanGroups(iban) })}
            />
            <Champ
              label="BIC"
              mono
              mask="bic"
              value={account.bic}
              error={errors['account.bic']}
              autocomplete="off"
              onChange={(bic) => setAccount({ ...account, bic: bic.replace(/\s/gu, '').toUpperCase() })}
            />
          </div>
        ) : (
          <Alerte
            tone="neutral"
            icon="lock"
            title="Réservé au Directeur"
            text="La délégation administrative a été retirée. Le Directeur saisit ce compte ; sa confirmation par téléphone attend le retour de la délégation, car elle revient à un autre collaborateur."
          />
        )}
      </Carte>
      <Carte title="5. Espace créancier">
        <Case
          label="Accès à partenaires.legarec.fr"
          description="Les comptes s’invitent ensuite depuis Équipe."
          checked={identity.portalEnabled}
          onToggle={(portalEnabled) => setIdentity({ ...identity, portalEnabled })}
        />
      </Carte>
      <div className={css.bar}>
        <span role="status">
          Créancier non enregistré
          {missing > 0 ? ` · ${missing} champ${missing > 1 ? 's' : ''} à compléter` : ' · prêt à créer'}
        </span>
        <span className={layout.inline}>
          <Bouton label="Annuler" variant="secondary" href="/creanciers" />
          <Bouton type="submit" label="Créer le créancier" />
        </span>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- Change

function Change({ file, managers }: { file: CreditorFile; managers: { id: string; name: string }[] }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  /** What the screen was opened with, or has been told of since. */
  const [base, setBase] = useState(file);
  const [siren, setSiren] = useState(sirenGroups(file.siren));
  const [identity, setIdentity] = useState<Identity>(file.identity);
  const [contacts, setContacts] = useState<Contact[]>(contactsOf(file));
  const [amending, setAmending] = useState<MandateText | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const path = `/creditors/${file.id}`;
  const last = file.mandates[0];
  const current = file.mandates.find((mandate) => mandate.state === 'CURRENT');
  const typed = JSON.stringify([siren.replace(/\s/gu, ''), identity, contacts]);
  const same = (other: CreditorFile) => typed === JSON.stringify([other.siren.replace(/\s/gu, ''), other.identity, contactsOf(other)]);
  const dirty = !same(file);
  const load = (from: CreditorFile) => {
    setBase(from);
    setSiren(sirenGroups(from.siren));
    setIdentity(from.identity);
    setContacts(contactsOf(from));
  };
  if (file.version !== base.version && (same(base) || !dirty)) load(file);
  // Changed by someone else meanwhile: what is typed stays, and is not recorded over it unknowingly.
  const stale = file.version !== base.version && dirty && !same(base);
  const edits = creditorEdits({ siren: base.siren, identity: base.identity, contacts: contactsOf(base) }, { siren, identity, contacts });
  const form = useRef<HTMLFormElement>(null);
  useUnsaved(dirty);
  const moved = (error: unknown) => {
    if (!(error instanceof ApiError) || error.status !== 409) return false;
    toast({ message: 'Cette fiche a changé entre-temps : vérifiez-la avant de recommencer. Rien n’a été enregistré.', tone: 'danger' });
    return true;
  };

  const save = async () => {
    // The SIREN is checked when it changes only: one recorded before the check stays as it is (06/12/2026).
    const parsed = (
      sirenGroups(siren) === sirenGroups(base.siren)
        ? creditorChanges.omit({ version: true })
        : newCreditor.pick({ siren: true, identity: true, contacts: true })
    ).safeParse({
      siren,
      identity,
      contacts,
    });
    setErrors(parsed.success ? {} : errorsOf(parsed.error.issues));
    if (!parsed.success) {
      toast({ message: 'Des champs sont à corriger avant d’enregistrer.', tone: 'danger' });
      return focusFirstError(form);
    }
    setSaving(true);
    try {
      await change(path, { method: 'PUT', body: { version: base.version, ...parsed.data } });
      const before = creditorChanges.omit({ version: true }).safeParse({ siren: base.siren, identity: base.identity, contacts: base.contacts });
      toast({
        message: `Fiche de ${companyName(parsed.data.identity.name, parsed.data.identity.legalName)} enregistrée.`,
        undo: before.success ? () => void change(path, { method: 'PUT', body: { version: base.version + 1, ...before.data } }) : undefined,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && (error.body as { code?: string } | null)?.code === 'SIREN_TAKEN') {
        setErrors({ siren: 'Un créancier porte déjà ce SIREN.' });
        focusFirstError(form);
        toast({ message: 'Un créancier porte déjà ce SIREN. Rien n’a été enregistré.', tone: 'danger' });
      } else if (!moved(error)) toast({ message: 'L’enregistrement n’a pas abouti. Votre saisie est conservée à l’écran : réessayez.', tone: 'danger' });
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
        { k: 'Créancier', v: companyName(file.identity.name, file.identity.legalName) },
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
    <div className={layout.stack}>
      <Bouton
        label="Fiche du créancier"
        icon="arrow-left"
        variant="link"
        size="sm"
        href={`/creanciers/${creditorPath(file)}`}
        layout={{ alignSelf: 'flex-start' }}
      />
      <PageHeader title={`Modifier ${companyName(file.identity.name, file.identity.legalName)}`} description="Fiche, contacts, mandat et compte bancaire" />
      {stale && (
        <Alerte
          tone="warning"
          title="Cette fiche a changé"
          text={`${file.updatedBy ? fullName(file.updatedBy) : 'Quelqu’un'} l’a modifiée (${file.updatedAt.toLowerCase()}). Rechargez avant d’enregistrer : votre saisie reste à l’écran.`}
          actionLabel="Recharger"
          onAction={() => setBase(file)}
        />
      )}
      {current && !current.hasContract && (
        <Alerte
          tone="warning"
          title="Convention signée à déposer"
          text={`Le mandat de ${companyName(file.identity.name, file.identity.legalName)} est actif depuis le ${formatDate(current.startsOn)} sans convention signée.`}
        />
      )}
      <form
        className={layout.stack}
        noValidate
        autoComplete="off"
        aria-label="Fiche du créancier"
        ref={form}
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty && !stale && !saving) void save();
        }}
      >
        <Carte title="1. Identité" info="Reprise sur les courriers, les factures et dans l’espace créancier">
          <IdentityFields
            value={identity}
            onChange={setIdentity}
            errors={errors}
            managers={managers}
            siren={{
              value: siren,
              problem:
                sirenGroups(siren) !== sirenGroups(base.siren) && /^\d{9}$/u.test(siren.replace(/\s/gu, '')) && !isValidSiren(siren)
                  ? 'Ce SIREN n’est pas valide : vérifiez les chiffres.'
                  : undefined,
              onChange: setSiren,
              help: 'À corriger seulement s’il a été mal saisi : il figure sur les courriers et les factures',
            }}
          />
        </Carte>
        <Carte title="2. Interlocuteurs" info="Le principal reçoit les relevés, les factures et les demandes d’accord">
          <ContactFields value={contacts} onChange={setContacts} errors={errors} />
        </Carte>
        <input type="submit" hidden />
      </form>
      <Carte title="3. Mandat" description="Les conditions ne se corrigent que par un avenant daté">
        <div className={layout.stack}>
          {current ? (
            <>
              <p className={layout.body}>
                <Badge label="Mandat actif" tone="success" /> En vigueur depuis le {formatDate(current.startsOn)}
              </p>
              <MandateTerms mandate={current} />
            </>
          ) : (
            <Alerte tone="warning" title="Aucun mandat actif" text="Aucun dossier ne s’ouvre tant qu’aucun mandat n’est en vigueur." />
          )}
          {amending ? (
            <form
              className={layout.stack}
              noValidate
              autoComplete="off"
              aria-label="Avenant"
              onSubmit={(event) => {
                event.preventDefault();
                amend();
              }}
            >
              <MandateFields value={amending} onChange={setAmending} errors={errors} former={last} />
              <div className={layout.end}>
                <Bouton variant="secondary" label="Abandonner l’avenant" onPress={() => (setAmending(null), setErrors({}))} />
                <Bouton type="submit" label="Enregistrer l’avenant" />
              </div>
            </form>
          ) : (
            last && (
              <div>
                <Bouton variant="secondary" size="sm" label="Préparer un avenant" onPress={() => setAmending({ ...asText(last), startsOn: '', endsOn: '' })} />
              </div>
            )
          )}
          <MandateVersions versions={file.mandates} />
        </div>
      </Carte>
      <AccountCard file={file} onMoved={moved} />
      <Carte title="5. Espace créancier">
        <Case
          label="Accès à partenaires.legarec.fr"
          description="Les comptes s’invitent ensuite depuis Équipe."
          checked={identity.portalEnabled}
          onToggle={(portalEnabled) => setIdentity({ ...identity, portalEnabled })}
        />
      </Carte>
      {dirty && (
        <div className={css.bar} role="status">
          <span className={css.edits}>
            <strong>Modifications non enregistrées</strong>
            {edits.length > 0 && <span>{edits.join(', ')}</span>}
          </span>
          <span className={layout.inline}>
            <Bouton
              label="Annuler"
              variant="secondary"
              disabled={saving}
              onPress={() => {
                load(file);
                setErrors({});
              }}
            />
            <Bouton label="Enregistrer" loading={saving} disabled={stale} onPress={() => void save()} />
          </span>
        </div>
      )}
    </div>
  );
}
