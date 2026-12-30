import {
  addedInvoices,
  caseCheckResult,
  caseChoices,
  caseOpened,
  companyName,
  DEBTOR_KIND_LABELS,
  directs,
  formatDate,
  fullName,
  isCompanyNumber,
  isValidSiret,
  LEGAL_FORMS,
  newCase,
  parseCents,
  personName,
  sirenText,
  siretText,
  todayInParis,
  type NewCase,
  nameKept,
} from '@legarec/contracts';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { exact } from '../../features/cases/shared';
import { ScenarioField, type ScenarioValue } from '../../features/creditors/ScenarioField';
import { Sirene } from '../../features/Sirene';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { counted } from '../../lib/groups';
import { useUser } from '../../lib/session';
import { useDebounced } from '../../lib/useDebounced';
import { useConfirm, useToast } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { DateField, Select, Toggle } from '../../ui/forms';
import { Button, Card, Empty, Fact, Failure, Field, Loading, Notice, Problem, Txt } from '../../ui/kit';

type Kind = NewCase['kind'];
type Errors = Record<string, string | undefined>;
interface ContactText {
  kind: 'PHONE' | 'EMAIL';
  label: string;
  value: string;
  primary: boolean;
}
const LABELS = { PHONE: ['Mobile', 'Standard', 'Ligne directe'], EMAIL: ['Comptabilité', 'Direction', 'Contact', 'Autre'] };
const INVOICE = { number: '', externalRef: '', issuedOn: '', dueOn: '', amount: '', left: '' };
type InvoiceText = typeof INVOICE;
const EMPTY = {
  creditorId: '',
  externalReference: '',
  kind: 'COMPANY' as Kind,
  number: '',
  name: '',
  nameConfirmed: false,
  legalForm: '',
  address: '',
  postalCode: '',
  city: '',
  contactName: '',
  contactTitle: '',
};
const REFUSALS: Record<string, string> = {
  CASE_EXISTS: 'Un dossier est déjà ouvert pour ce débiteur chez ce créancier.',
  DEBTOR_MISMATCH:
    'Ce SIRET appartient à une entreprise déjà enregistrée sous un autre nom ou un autre type de débiteur : vérifiez-les, ou faites modifier le débiteur depuis l’un de ses dossiers.',
  NO_MANDATE: 'Aucun mandat actif : aucun dossier ne s’ouvre.',
  INVOICE_EXISTS: 'Une de ces factures figure déjà dans le dossier.',
  CASE_CLOSED: 'Ce dossier est clos.',
};
const errorsOf = (issues: readonly { path: readonly PropertyKey[]; message: string }[]): Errors =>
  Object.fromEntries(issues.map((issue) => [issue.path.map(String).join('.'), issue.message]));

/** Opens a case: a debtor, their coordinates and their unpaid invoices (validated proposal 2). */
export default function NewCasePage() {
  const { data, error, refetch } = useApi(caseChoices, '/cases/choices');
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  if (!data.creditors.length) return <Empty icon="building" title="Aucun créancier" text="Ajoutez un créancier pour lui confier des dossiers." />;
  return <Form choices={data} />;
}

function Form({ choices }: { choices: z.infer<typeof caseChoices> }) {
  const user = useUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { creancier } = useLocalSearchParams<{ creancier?: string }>();
  const [form, setForm] = useState({ ...EMPTY, creditorId: choices.creditors.find(({ id }) => id === creancier)?.id ?? '' });
  /** The name taken from the register, which nobody typed: another entry replaces it. */
  const [filled, setFilled] = useState('');
  const [contacts, setContacts] = useState<ContactText[]>([]);
  const [invoices, setInvoices] = useState<InvoiceText[]>([INVOICE]);
  const [officer, setOfficer] = useState('');
  // Unchanged, the scenario of the mandate.
  const [scenario, setScenario] = useState<ScenarioValue | null>(null);
  const [errors, setErrors] = useState<Errors>({});

  const individual = form.kind === 'INDIVIDUAL';
  const number = useDebounced(form.number);
  const known = !individual && isCompanyNumber(number) ? number : '';
  // In the body of a request: the number of a sole trader names a person.
  const check = useQuery({
    queryKey: ['case-check', form.creditorId, known],
    queryFn: () => api(caseCheckResult, '/cases/check', { method: 'POST', body: { creditorId: form.creditorId, number: known } }),
    enabled: form.creditorId !== '',
    gcTime: 0,
  });
  const state = form.creditorId ? check.data : undefined;
  const mandate = state?.mandate ?? null;
  const open = known ? (state?.open ?? null) : null;

  const parsedInvoices = invoices.map((invoice) => ({
    ...invoice,
    amount: parseCents(invoice.amount) ?? Number.NaN,
    left: parseCents(invoice.left) ?? Number.NaN,
  }));
  const principal = parsedInvoices.reduce((sum, invoice) => sum + (Number.isFinite(invoice.left) ? invoice.left : 0), 0);
  const day = todayInParis();
  const overdue = parsedInvoices.filter((invoice) => invoice.dueOn && invoice.dueOn < day);
  const early = invoices.filter((invoice) => invoice.dueOn && invoice.dueOn >= day);
  const indemnity = !individual && mandate?.fixedIndemnity ? overdue.length * 4000 : 0;
  const daysLate = Math.max(0, ...overdue.map((invoice) => Math.round((Date.parse(day) - Date.parse(invoice.dueOn)) / 86_400_000)));
  const creditorName = companyName(choices.creditors.find((creditor) => creditor.id === form.creditorId)?.name);
  const debtorName = (name: string, person = individual) => (person ? fullName(name) : companyName(name));
  const expected = { principal, invoices: invoices.length };
  const blocked = state !== undefined && !mandate;

  const set = (some: Partial<typeof EMPTY>) => setForm((current) => ({ ...current, ...some }));
  const field = (key: Exclude<keyof typeof EMPTY, 'kind' | 'nameConfirmed' | 'creditorId'>, label: string, more: Partial<Parameters<typeof Field>[0]> = {}) => (
    <Field
      label={label}
      value={form[key]}
      error={errors[key]}
      autoComplete="off"
      autoCorrect={false}
      onChangeText={(value) => set({ [key]: value })}
      {...more}
    />
  );
  /** Says a refusal of the rules; any other failure stays in the confirmation. */
  const attempt = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      await check.refetch();
      const reason = REFUSALS[error.code ?? ''] ?? 'La situation a changé entre-temps : vérifiez avant de recommencer.';
      toast({ message: `${reason} Rien n’a été enregistré.`, tone: 'danger' });
    }
  };
  const refuse = (found: Errors) => {
    setErrors(found);
    toast({ tone: 'danger', message: `${counted(Object.keys(found).length, 'champ')} à corriger avant d’enregistrer.` });
  };
  const show = (id: string) => router.replace({ pathname: '/debiteurs/[id]', params: { id } });

  const add = (target: NonNullable<typeof open>) => {
    const parsed = addedInvoices.safeParse({ version: target.version, invoices: parsedInvoices, expected });
    if (!parsed.success) return refuse(errorsOf(parsed.error.issues));
    setErrors({});
    confirm({
      title: `Ajouter ${counted(invoices.length, 'facture')} à ce dossier ?`,
      body: 'Les factures s’ajoutent au dossier ouvert. Aucun message ne part.',
      details: [
        { k: 'Dossier', v: `${target.reference} · ${debtorName(target.name)}` },
        { k: 'Factures', v: parsed.data.invoices.map((invoice) => invoice.number || 'n° généré').join(', ') },
        { k: 'Principal ajouté', v: exact(principal) },
        { k: 'Indemnités ajoutées', v: exact(indemnity) },
      ],
      confirmLabel: 'Ajouter les factures',
      onConfirm: () =>
        attempt(async () => {
          await change(`/cases/${target.id}/invoices`, { body: parsed.data });
          toast({ message: `Factures ajoutées au dossier ${target.reference}.` });
          show(target.id);
        }),
    });
  };
  const submit = () => {
    if (open) return add(open);
    const parsed = newCase.safeParse({
      ...form,
      number: individual ? '' : form.number,
      legalForm: individual ? '' : form.legalForm,
      mandateId: mandate?.id ?? '',
      contacts,
      invoices: parsedInvoices,
      ...(scenario ?? (mandate ? { scenario: mandate.scenario, scenarioId: mandate.scenarioId } : {})),
      toMe: officer === 'me',
      expected,
    });
    if (!parsed.success) {
      // Without a creditor, neither the mandate nor its scenario is a field to correct.
      const { mandateId: _mandate, scenario: _scenario, ...found } = errorsOf(parsed.error.issues);
      // The rules on several fields are only checked once each field is right.
      return refuse({ ...(!individual && !isValidSiret(form.number) ? { number: 'Ce SIRET n’est pas valide (14 chiffres).' } : {}), ...found });
    }
    setErrors({});
    const { data } = parsed;
    const given = choices.officers.find((person) => person.id === officer);
    const digits = data.number.replace(/\s/gu, '');
    confirm({
      title: 'Ouvrir ce dossier ?',
      body: 'Aucun message ne part à l’ouverture : la première relance attend l’envoi du premier courrier.',
      details: [
        { k: 'Créancier', v: creditorName },
        {
          k: 'Débiteur',
          v: `${debtorName(data.name)} · ${individual ? 'particulier' : digits.length === 14 ? siretText(data.number) : sirenText(data.number)}`,
        },
        { k: 'Factures', v: String(data.invoices.length) },
        { k: 'Principal', v: exact(principal) },
        { k: 'Indemnités', v: exact(indemnity) },
        { k: 'Gestionnaire', v: given ? fullName(given.name) : officer === 'me' ? personName(user.firstName, user.lastName) : 'À attribuer' },
        ...(given && !directs(user.role) ? [{ k: 'Attribution, pour le compte de', v: `${fullName(user.directorName)}, Directeur` }] : []),
      ],
      confirmLabel: 'Ouvrir le dossier',
      onConfirm: () =>
        attempt(async () => {
          const { id, reference } = await change('/cases', { body: data, schema: caseOpened });
          // Giving it to someone else is a right of its own.
          const assigned =
            !given ||
            (await change('/cases/assign', { body: { ids: [id], officerId: given.id } }).then(
              () => true,
              () => false,
            ));
          toast(
            assigned
              ? { message: `Dossier ${reference} ouvert.` }
              : { message: `Dossier ${reference} ouvert, mais pas attribué : attribuez-le depuis la liste.`, tone: 'danger' },
          );
          show(id);
        }),
    });
  };
  const changeContact = (index: number, some: Partial<ContactText>) =>
    setContacts(
      contacts.map((contact, position) => {
        if (position === index) return { ...contact, ...some };
        return some.primary && contact.kind === contacts[index]!.kind ? { ...contact, primary: false } : contact;
      }),
    );
  const addContact = (kind: ContactText['kind']) =>
    setContacts([...contacts, { kind, label: LABELS[kind][0]!, value: '', primary: !contacts.some((contact) => contact.kind === kind && contact.primary) }]);
  const changeInvoice = (index: number, key: keyof InvoiceText, value: string) =>
    setInvoices(
      invoices.map((item, position) =>
        position === index ? { ...item, [key]: value, ...(key === 'amount' && item.left === item.amount ? { left: value } : {}) } : item,
      ),
    );

  return (
    <FormPage
      foot={
        <Button
          label={open ? 'Ajouter les factures' : 'Ouvrir le dossier'}
          disabled={blocked || (open !== null && !open.canAct)}
          busy={check.isFetching}
          onPress={submit}
        />
      }
    >
      <Card title="1. Créancier">
        <Select
          label="Créancier"
          value={form.creditorId}
          error={errors.creditorId}
          options={choices.creditors.map((creditor) => ({ value: creditor.id, label: companyName(creditor.name) }))}
          onChange={(creditorId) => set({ creditorId })}
        />
        {field('externalReference', 'Réf. créancier (facultatif)', { help: 'Numéro de client chez le créancier' })}
        {mandate && (
          <View style={{ gap: 8 }}>
            <Fact label="Mandat" value={`Actif depuis le ${formatDate(mandate.since)}`} />
            {mandate.terms.map((term) => (
              <Fact key={term.label} {...term} />
            ))}
          </View>
        )}
        {mandate && !mandate.hasContract && (
          <Notice tone="warning" title="Convention signée à déposer" text="Le mandat est actif, mais sa convention signée manque sur la fiche du créancier." />
        )}
        {blocked && (
          <Notice
            tone="danger"
            title="Aucun mandat actif"
            text={
              state.startsOn
                ? `Le mandat de ${creditorName} prend effet le ${formatDate(state.startsOn)}. Aucun dossier ne s’ouvre avant.`
                : `Aucun mandat de ${creditorName} n’est en vigueur. Aucun dossier ne s’ouvre.`
            }
          />
        )}
        {!!check.error && <Problem text="Le mandat du créancier n’a pas pu être lu. Vérifiez votre connexion." />}
      </Card>
      <Card title="2. Débiteur">
        <Select
          label="Type de débiteur"
          value={form.kind}
          options={(Object.keys(DEBTOR_KIND_LABELS) as Kind[]).map((kind) => ({ value: kind, label: DEBTOR_KIND_LABELS[kind] }))}
          onChange={(kind) => set({ kind, nameConfirmed: false })}
        />
        {!individual && field('number', 'SIRET', { keyboardType: 'number-pad', maxLength: 18 })}
        {!individual && (
          <Sirene
            number={form.number}
            onUse={(record) => {
              set({
                name: nameKept(form.name, record.name, filled),
                legalForm: record.legalCategory in LEGAL_FORMS ? record.legalCategory : form.legalForm,
                address: record.line,
                postalCode: record.postalCode,
                city: record.city,
              });
              setFilled(record.name);
            }}
          />
        )}
        {field('name', individual ? 'Nom et prénom' : 'Raison sociale')}
        {!individual && (
          <Select
            label="Forme juridique (facultatif)"
            value={form.legalForm}
            help="Inconnue : pas de score de risque"
            options={[{ value: '', label: 'Inconnue' }, ...Object.entries(LEGAL_FORMS).map(([value, label]) => ({ value, label }))]}
            onChange={(legalForm) => set({ legalForm })}
          />
        )}
        {field('address', 'Adresse')}
        {field('postalCode', 'Code postal', { keyboardType: 'number-pad', maxLength: 5 })}
        {field('city', 'Ville')}
        <Toggle
          label={individual ? 'Nom confirmé' : 'Raison sociale confirmée'}
          description="C’est bien le débiteur nommé sur les factures."
          value={form.nameConfirmed}
          onChange={(nameConfirmed) => set({ nameConfirmed })}
        />
        {!!errors.nameConfirmed && <Problem text={errors.nameConfirmed} />}
        {individual && (
          <Notice
            tone="info"
            text="Pas d’indemnité de 40 €. Intérêts au taux légal, après mise en demeure seulement. Identifiant de connexion : la référence du dossier."
          />
        )}
        {!!known && state?.known && (
          <Notice
            tone="info"
            text={`Cette entreprise est déjà enregistrée : ${debtorName(state.known.name, state.known.kind === 'INDIVIDUAL')} (${DEBTOR_KIND_LABELS[state.known.kind].toLowerCase()}). Le dossier portera ce nom.`}
          />
        )}
        {open && (
          <>
            <Notice
              tone="warning"
              title={open.canAct ? `${debtorName(open.name)} a déjà un dossier chez ${creditorName}` : 'Lecture seule'}
              text={
                open.canAct
                  ? `${open.reference}, suivi par ${open.officer ? fullName(open.officer) : 'personne'}. Les factures saisies s’ajoutent à ce dossier.`
                  : `Ce dossier est suivi par ${open.officer ? fullName(open.officer) : 'un autre collaborateur'}. Vous pouvez le consulter ; votre consultation est notée dans l’historique. L’ajout de factures revient au Responsable du recouvrement.`
              }
            />
            <Button look="secondary" label="Voir le dossier" onPress={() => router.push({ pathname: '/debiteurs/[id]', params: { id: open.id } })} />
          </>
        )}
        {!!known && !!state?.others.length && (
          <Notice
            tone="info"
            title="Ce débiteur doit aussi à un autre créancier"
            text={`${state.others.map((other) => `${other.creditor} · ${counted(other.invoices, 'facture')}`).join(', ')}. Dossiers, coordonnées et paiements restent séparés ; le code d’accès et les plafonds de contact sont communs.`}
          />
        )}
      </Card>
      {!open && (
        <Card title="3. Coordonnées">
          <Txt kind="small">
            {creditorName ? `Transmises par ${creditorName}, propres à ce créancier. Non vérifiées.` : 'Propres à ce créancier. Non vérifiées.'}
          </Txt>
          {field('contactName', 'Interlocuteur (facultatif)')}
          {field('contactTitle', 'Fonction (facultatif)')}
          {contacts.map((contact, index) => {
            const phone = contact.kind === 'PHONE';
            const name = `${phone ? 'Téléphone' : 'E-mail'} ${index + 1}`;
            return (
              <View key={index} style={{ gap: 12 }}>
                <Field
                  label={name}
                  keyboardType={phone ? 'phone-pad' : 'email-address'}
                  autoCapitalize="none"
                  autoComplete="off"
                  autoCorrect={false}
                  value={contact.value}
                  error={errors[`contacts.${index}.value`]}
                  onChangeText={(value) => changeContact(index, { value })}
                />
                <Select
                  label={`Libellé, ${name.toLowerCase()}`}
                  value={contact.label}
                  options={LABELS[contact.kind].map((label) => ({ value: label, label }))}
                  onChange={(label) => changeContact(index, { label })}
                />
                <Toggle label="Principal" value={contact.primary} disabled={contact.primary} onChange={() => changeContact(index, { primary: true })} />
                <Button
                  look="link"
                  icon="trash"
                  label={`Retirer : ${name.toLowerCase()}`}
                  onPress={() => setContacts(contacts.filter((_, at) => at !== index))}
                />
              </View>
            );
          })}
          <Button look="secondary" icon="phone" label="Ajouter un numéro" disabled={contacts.length >= 20} onPress={() => addContact('PHONE')} />
          <Button look="secondary" icon="mail" label="Ajouter une adresse e-mail" disabled={contacts.length >= 20} onPress={() => addContact('EMAIL')} />
        </Card>
      )}
      <Card title="4. Factures impayées">
        <Txt kind="small">Le PDF de la facture se joindra depuis le dossier.</Txt>
        {!!errors.invoices && <Problem text={errors.invoices} />}
        {invoices.map((invoice, index) => {
          const suffix = invoices.length > 1 ? `, facture ${index + 1}` : '';
          const cell = (key: keyof InvoiceText, label: string) => ({
            label: `${label}${suffix}`,
            value: invoice[key],
            error: errors[`invoices.${index}.${key}`],
          });
          const typed = (key: keyof InvoiceText) => (value: string) => changeInvoice(index, key, value);
          return (
            <View key={index} style={{ gap: 12 }}>
              {invoices.length > 1 && <Txt kind="strong">Facture {index + 1}</Txt>}
              <Field
                {...cell('number', 'N° de facture (facultatif)')}
                help="Vide : généré automatiquement."
                autoCorrect={false}
                onChangeText={typed('number')}
              />
              <Field {...cell('externalRef', 'Réf. créancier de la facture (facultatif)')} autoCorrect={false} onChangeText={typed('externalRef')} />
              <DateField {...cell('issuedOn', 'Émise le')} onChange={typed('issuedOn')} />
              <DateField {...cell('dueOn', 'Échéance')} onChange={typed('dueOn')} />
              <Field {...cell('amount', 'Montant TTC (€)')} keyboardType="decimal-pad" onChangeText={typed('amount')} />
              <Field {...cell('left', 'Reste dû (€)')} keyboardType="decimal-pad" onChangeText={typed('left')} />
              {invoices.length > 1 && (
                <Button
                  look="link"
                  icon="trash"
                  label={`Retirer la facture ${index + 1}`}
                  onPress={() => setInvoices(invoices.filter((_, at) => at !== index))}
                />
              )}
            </View>
          );
        })}
        {early.map((invoice, index) => (
          <Notice
            key={index}
            tone="info"
            text={`${invoice.number || 'Une facture'} est due le ${formatDate(invoice.dueOn)} : acceptée et signalée, sans intérêts ni indemnité avant cette date.`}
          />
        ))}
        <Button look="secondary" icon="plus" label="Ajouter une facture" disabled={invoices.length >= 50} onPress={() => setInvoices([...invoices, INVOICE])} />
      </Card>
      {!open && (
        <Card title="5. Suivi">
          <Select
            label="Gestionnaire"
            value={officer}
            help={choices.mayAssign && !directs(user.role) && officer && officer !== 'me' ? 'Attribution pour le compte du Directeur' : undefined}
            options={[
              { value: '', label: 'À attribuer' },
              { value: 'me', label: 'Moi-même' },
              ...(choices.mayAssign ? choices.officers.map((person) => ({ value: person.id, label: fullName(person.name) })) : []),
            ]}
            onChange={setOfficer}
          />
          <ScenarioField
            help="Celui du mandat, modifiable"
            value={scenario ?? { scenario: mandate?.scenario ?? 'BUSINESS', scenarioId: mandate?.scenarioId ?? null }}
            kept={mandate?.scenarioId ?? null}
            onChange={setScenario}
          />
        </Card>
      )}
      <Card title="Récapitulatif">
        <Fact label="Factures" value={String(invoices.length)} />
        <Fact label="Principal" value={exact(principal)} />
        <Fact label={`Indemnités (${indemnity / 4000} × 40 €)`} value={exact(indemnity)} />
        <Fact label="Retard max." value={`${daysLate} j`} />
        <Fact strong label="Total hors intérêts" value={exact(principal + indemnity)} />
      </Card>
    </FormPage>
  );
}
