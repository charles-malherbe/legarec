import {
  billingSaved,
  BILLING_MODEL_OF,
  centsMark,
  companyName,
  formatDate,
  parseCents,
  readContractTerms,
  sirenText,
  softCapitals,
  templatesData,
  todayInParis,
  vatNumber,
  type BillingData,
  type BillingDraft,
  type BillingLine,
  type BillingType,
} from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi, useChange } from '../../lib/data';
import { RefusedError } from '../../lib/refusals';
import { useConfirm, useToast } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { Select } from '../../ui/forms';
import { Button, Card, Fact, Field, Txt } from '../../ui/kit';
import { ForDirector } from '../Page';
import { useKeepTyped } from '../useKeepTyped';
import { billingRefusal, dueIn30Days, draftOf, money, readLines, signerText, typedMoney, type BillingDocument, type Kind } from './billing';
import { TermField } from './TermField';
import { COMMISSION_LABEL, CONTRACT_TERMS, firmLines, TYPES } from './templates';

/** The client chosen when the quote is for someone who is not a creditor yet. */
const PROSPECT = 'prospect';
const EMPTY_PROSPECT = { name: '', address: '', siren: '', signer: '' };
const NO_CLIENT: BillingData['clients'][number] = { id: '', name: '', legal: '', siren: '', address: '', signer: '' };
const plainSiren = (value: string) => value.replace(/\s/gu, '');

/** « 1. Type de document »: an « Avoir » corrects an invoice already issued, on a page of its own. */
export function KindSelect({ value, onChange }: { value: Kind; onChange: (kind: Kind) => void }) {
  return (
    <Select<Kind>
      label="1. Type de document"
      value={value}
      options={[
        ...(['INVOICE', 'QUOTE', 'CONTRACT'] as const).map((type) => ({ value: type, label: TYPES[type].label, hint: TYPES[type].hint })),
        { value: 'CREDIT_NOTE', label: 'Avoir', hint: 'Corrige une facture émise' },
      ]}
      onChange={onChange}
    />
  );
}

/** « Créer depuis un modèle »: an invoice, a quote or a contract, kept as a draft without a number, or issued for good. */
export function DocumentForm(props: { data: BillingData; type: BillingType; copy?: BillingDocument; resume?: BillingDraft; onKind: (kind: Kind) => void }) {
  const { data, type, copy, resume, onKind } = props;
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { label: named, templates, issue: issueLabel } = TYPES[type];
  const quote = type === 'QUOTE';
  const contract = type === 'CONTRACT';
  // A model hidden or removed in Paramètres › Modèles is not offered; each type keeps at least one.
  const listed = useApi(templatesData, '/templates').data?.items;
  const hidden = new Set(
    listed ? Object.entries(BILLING_MODEL_OF).flatMap(([id, model]) => (listed.some((item) => item.id === id && !item.hidden) ? [] : [model])) : [],
  );
  const offered = templates.filter((item) => !hidden.has(`${type}:${item.id}`));
  const [picked, setPicked] = useState(resume?.templateId ?? '');
  const template = templates.find((item) => item.id === picked) ?? offered[0] ?? templates[0]!;
  const [clientId, setClientId] = useState(
    resume ? (resume.clientId ?? PROSPECT) : ((data.clients.find((item) => item.name === copy?.client) ?? data.clients[0])?.id ?? (quote ? PROSPECT : '')),
  );
  const [prospect, setProspect] = useState(resume?.prospect ? { ...resume.prospect, siren: resume.prospect.siren ?? '' } : EMPTY_PROSPECT);
  /** Null as long as the lines are those of the template. */
  const [typedLines, setLines] = useState<BillingLine[] | null>(() =>
    resume
      ? resume.lines.map((line) => ({ label: line.label, quantity: String(line.quantity).replace('.', ','), unitPrice: typedMoney(line.unitPrice) }))
      : // The list only holds the total with VAT: the copy starts from the amount before VAT.
        copy?.amount
        ? [{ label: copy.subject, quantity: '1', unitPrice: (Math.round(copy.amount / 1.2) / 100).toFixed(2).replace('.', centsMark()) }]
        : null,
  );
  const [terms, setTerms] = useState(resume?.terms?.length ? resume.terms : CONTRACT_TERMS);
  const [draftId, setDraftId] = useState(resume?.id ?? null);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const leave = useKeepTyped(touched);

  const lines = typedLines ?? firmLines(template.lines);
  const read = readLines(lines);
  const { totals } = read;
  const toProspect = quote && clientId === PROSPECT;
  const siren = plainSiren(prospect.siren);
  const prospectWrong = toProspect && siren !== '' && !/^\d{9}$/u.test(siren) ? 'Le SIREN compte 9 chiffres.' : undefined;
  const client = toProspect
    ? {
        ...NO_CLIENT,
        name: prospect.name || 'Prospect',
        legal: prospect.name || 'Prospect à renseigner',
        siren: prospectWrong ? '' : siren,
        signer: prospect.signer,
      }
    : (data.clients.find((item) => item.id === clientId) ?? data.clients[0] ?? NO_CLIENT);
  const today = todayInParis();
  const dueOn = dueIn30Days(today);
  const number = data.nextNumbers[type] ?? '';
  const term = (id: string) => terms.find((item) => item.id === id)?.value ?? '';
  const incomplete = toProspect && (!prospect.name.trim() || !!prospectWrong);
  const issuable = !incomplete && (contract ? !!clientId && !!readContractTerms(terms) : lines.length > 0 && totals.net > 0);
  const edit = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      setTouched(true);
      set(value);
    };
  };
  const update = (index: number, part: Partial<BillingLine>) =>
    edit(setLines)(lines.map((line, position) => (position === index ? { ...line, ...part } : line)));
  const person = (part: Partial<typeof prospect>) => edit(setProspect)({ ...prospect, ...part });

  const post = (draft: boolean) =>
    change('/billing', {
      body: {
        type,
        templateId: template.id,
        clientId: toProspect ? null : clientId,
        ...(toProspect
          ? { prospect: { name: prospect.name.trim(), address: prospect.address.trim(), siren: siren || null, signer: prospect.signer.trim() } }
          : {}),
        lines: contract ? [] : read.lines,
        terms: contract ? terms : [],
        draft,
        draftId,
        ...(draft || contract ? {} : { expectedGross: totals.gross }),
      },
      schema: billingSaved,
    });
  const save = async () => {
    setSaving(true);
    try {
      // Saved again, the same draft is replaced, never doubled.
      setDraftId((await post(true)).id);
      setTouched(false);
      toast({ message: `Brouillon ${draftOf(type)} enregistré pour ${companyName(client.name, client.legal)} : sans numéro, visible de vous seul.` });
    } catch (error) {
      toast({ message: billingRefusal(error, type) ?? 'L’enregistrement a échoué. Réessayez.', tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };
  const issue = () =>
    confirm({
      title:
        type === 'INVOICE'
          ? `Émettre la facture ${number} ?`
          : quote
            ? `Émettre le devis ${number} pour ${companyName(client.name, client.legal)} ?`
            : `Émettre le contrat ${number} ?`,
      body:
        type === 'INVOICE'
          ? `Le numéro devient définitif et la facture ne peut plus être modifiée : toute correction passera par un avoir. Échéance au ${formatDate(dueOn)} ; vous l’envoyez ensuite depuis la liste, avec « Envoyer ».`
          : quote
            ? `Le numéro devient définitif et le devis ne peut plus être modifié. Valable 30 jours, jusqu’au ${formatDate(dueOn)} : le client le retourne daté et signé, et vous notez sa réponse depuis la liste (« Marquer accepté » ou « Marquer refusé »).`
            : 'Le numéro devient définitif et le contrat ne peut plus être modifié. Il est signé sur papier par les deux signataires ; vous notez ensuite la date de la seconde signature depuis la liste (« Marquer signé »).',
      confirmLabel: issueLabel,
      details: contract
        ? [
            { k: 'Modèle', v: template.label },
            { k: 'Créancier', v: softCapitals(client.legal) },
            { k: 'Signataires', v: [client.signer, data.firm.signer].filter(Boolean).map(signerText).join(' ; ') },
            { k: 'Taux', v: term('rate') },
            { k: 'Durée', v: `${term('term')}, à compter du ${term('start')}` },
          ]
        : [
            { k: 'Client', v: client.siren ? `${softCapitals(client.legal)} · SIREN ${sirenText(client.siren)}` : softCapitals(client.legal) },
            { k: 'Objet', v: template.label },
            { k: 'Total HT', v: money(totals.net) },
            { k: 'Total TTC', v: money(totals.gross) },
            { k: quote ? 'Valable jusqu’au' : 'Échéance', v: formatDate(dueOn) },
          ],
      onConfirm: async () => {
        try {
          const made = await post(false);
          toast({ message: `${named} ${made.number ?? number} ${type === 'INVOICE' ? 'émise' : 'émis'}.` });
          leave();
        } catch (error) {
          const refusal = billingRefusal(error, type);
          throw refusal ? new RefusedError(refusal) : error;
        }
      },
    });

  return (
    <FormPage
      foot={
        <>
          <Button label={issueLabel} disabled={!issuable} onPress={issue} />
          <Button look="secondary" label="Enregistrer le brouillon" busy={saving} disabled={incomplete} onPress={() => void save()} />
        </>
      }
    >
      <ForDirector />
      <Card>
        {/* A draft or a copy keeps its type. */}
        {resume || copy ? <Fact label="Type de document" value={named} /> : <KindSelect value={type} onChange={onKind} />}
        <Select
          label="2. Modèle"
          value={template.id}
          options={(offered.includes(template) ? offered : [template, ...offered]).map((item) => ({ value: item.id, label: item.label, hint: item.hint }))}
          help={
            type === 'INVOICE'
              ? `« ${COMMISSION_LABEL} » n’est pas proposée : elle est émise à la validation du lot de reversements, et déduite des sommes reversées.`
              : undefined
          }
          onChange={(id) => {
            setPicked(id);
            setLines(null);
          }}
        />
        <Select
          label="3. Client"
          value={clientId}
          options={[
            ...data.clients.map((item) => ({ value: item.id, label: companyName(item.name, item.legal) })),
            ...(quote ? [{ value: PROSPECT, label: 'Nouveau prospect…' }] : []),
          ]}
          help={
            toProspect
              ? 'Prospect : ses coordonnées sont gardées avec le devis.'
              : client.siren
                ? `SIREN ${sirenText(client.siren)} · TVA ${vatNumber(client.siren)}`
                : 'SIREN à renseigner (9 chiffres)'
          }
          onChange={edit(setClientId)}
        />
      </Card>
      {toProspect && (
        <Card title="Prospect">
          <Field label="Raison sociale" maxLength={200} value={prospect.name} onChangeText={(name) => person({ name })} />
          <Field label="Adresse" maxLength={300} value={prospect.address} onChangeText={(address) => person({ address })} />
          <Field
            label="SIREN"
            keyboardType="number-pad"
            maxLength={11}
            help="9 chiffres, si vous le connaissez"
            error={prospectWrong}
            value={prospect.siren}
            onChangeText={(value) => person({ siren: value })}
          />
          <Field label="Signataire" maxLength={200} help="Nom et fonction" value={prospect.signer} onChangeText={(signer) => person({ signer })} />
        </Card>
      )}
      {contract ? (
        <Card title="4. Conditions">
          {terms.map((item) => (
            <TermField
              key={item.id}
              term={item}
              onChange={(value) => edit(setTerms)(terms.map((entry) => (entry.id === item.id ? { ...entry, value } : entry)))}
            />
          ))}
        </Card>
      ) : (
        <Card title="4. Lignes">
          {lines.map((line, index) => (
            <View key={index} style={{ gap: 12 }}>
              <Field
                label={`Désignation, ligne ${index + 1}`}
                multiline
                maxLength={200}
                value={line.label}
                onChangeText={(label) => update(index, { label })}
              />
              <Field
                label={`Quantité, ligne ${index + 1}`}
                keyboardType="decimal-pad"
                maxLength={8}
                value={line.quantity}
                onChangeText={(quantity) => update(index, { quantity })}
              />
              <Field
                label={`Prix unitaire HT, ligne ${index + 1} (€)`}
                keyboardType="decimal-pad"
                value={line.unitPrice}
                error={parseCents(line.unitPrice) === null ? 'Saisissez un montant en euros, par exemple 208.80.' : undefined}
                onChangeText={(unitPrice) => update(index, { unitPrice })}
              />
              <Fact
                label={`Total HT, ligne ${index + 1}`}
                value={money(Math.round((read.lines[index]?.quantity ?? 0) * (read.lines[index]?.unitPrice ?? 0)))}
              />
              <Button
                look="link"
                icon="trash"
                label={`Supprimer la ligne ${index + 1}`}
                onPress={() => edit(setLines)(lines.filter((_, position) => position !== index))}
              />
            </View>
          ))}
          <Button
            look="secondary"
            icon="plus"
            label="Ajouter une ligne"
            onPress={() => edit(setLines)([...lines, { label: 'Nouvelle ligne', quantity: '1', unitPrice: '0' }])}
          />
        </Card>
      )}
      {!contract && (
        <Card title="Totaux">
          <Fact label="Total HT" value={money(totals.net)} />
          <Fact label="TVA 20 %" value={money(totals.vat)} />
          <Fact strong label="Total TTC" value={money(totals.gross)} />
          <Fact label={quote ? 'Valable jusqu’au' : 'Échéance'} value={formatDate(dueOn)} />
        </Card>
      )}
      <Txt kind="small">Le document se relit en PDF une fois émis ; l’aperçu au fil de la saisie est sur l’espace web.</Txt>
    </FormPage>
  );
}
