import {
  billingSaved,
  billingTotals,
  centsMark,
  companyName,
  formatCents,
  formatDate,
  fullName,
  isOwnTemplate,
  parseCents,
  readContractTerms,
  sirenText,
  softCapitals,
  todayInParis,
  vatNumber,
  withCentsMark,
  type BillingData,
  type BillingDraft,
  type BillingLine,
  type BillingType,
} from '@legarec/contracts';
import { Bouton, Champ, ChampChoix, ChampNombre, ChoixCartes, Feuille, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useChange } from '../../app/data';
import { ContractTermField } from './BillingFields';
import { daysAfter, money, refusalOf } from './billingShared';
import css from './Sheet.module.css';
import {
  DocumentAlerts,
  DocumentButton,
  Parties,
  PartyLines,
  SheetHead,
  SheetSide,
  Totals,
  useDocument,
  useSheetKeys,
  cellOf,
  Words,
  WordsLoading,
} from './SheetParts';
import { CONTRACT_TERMS, modelLabel, TYPES, type Template } from './templates';

/** No creditor recorded yet: the preview stays empty rather than failing. */
const NO_CLIENT: BillingData['clients'][number] = { id: '', name: '', legal: '', siren: '', address: '', signer: '' };
/** « Claire Besson, directrice financière » → « Claire BESSON, directrice financière »; « Signataire à compléter » as written. */
const signerText = (signer: string) => {
  const [name = '', ...rest] = signer.split(', ');
  return [/^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(name.trim()) ? fullName(name) : name, ...rest].join(', ');
};
/** The client chosen in the select when the quote is for someone who is not a creditor yet. */
const PROSPECT = 'prospect';
const EMPTY_PROSPECT = { name: '', address: '', siren: '', signer: '' };
/** Typed amount, as the field shows it: « 1 200.50 », or « 1 200,50 » under the comma of the firm (14/12/2026). */
const typedAmount = (cents: number) => formatCents(cents, { decimals: 'always' }).replace(/\s?€$/u, '');
/**
 * The lines of a template, written as the firm writes its amounts (« Séparateur des centimes », 14/12/2026): the unit
 * price prefilled (« 4974.40 » or « 4974,40 ») and the amounts quoted in a label; the quantities are left as they are.
 */
const firmLines = (lines: BillingLine[]): BillingLine[] =>
  lines.map((line) => ({ ...line, label: withCentsMark(line.label), unitPrice: line.unitPrice.replace(/[.,](?=\d{1,2}$)/u, centsMark()) }));

/** A document of the list, taken again as a new one. */
export type Copy = { client: string; subject: string; amount: number | null };
/** How each type is named on its sheet; the firm and the client as the document calls them. */
const NAMES: Record<BillingType, { number: string; parties: readonly [string, string] }> = {
  INVOICE: { number: 'N° de facture', parties: ['Émetteur', 'Client'] },
  QUOTE: { number: 'N° de devis', parties: ['Émetteur', 'Client'] },
  CONTRACT: { number: 'N° de contrat', parties: ['Cabinet', 'Créancier'] },
};
const NEW_LINE: BillingLine = { label: '', quantity: '1', unitPrice: '' };
/** « ENERGIES RHONE » and « Énergies Rhône » are the same name. */
const plain = (text = '') =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/**
 * An invoice, a quote or a contract typed on its own sheet (27/12/2026, « feuille blanche modifiable directement »): the
 * client, the lines and the terms are fields placed where the document prints them; its other words are those of the
 * template in service, read from the very page of the PDF.
 */
export function DocumentSheet({
  data,
  type,
  copy,
  resume,
  hiddenModels,
  own,
  onClose,
}: {
  data: BillingData;
  type: BillingType;
  /** The templates the firm added for this type. */
  own: Template[];
  copy?: Copy;
  resume?: BillingDraft;
  hiddenModels: Set<string>;
  onClose: () => void;
}) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const definition = TYPES[type];
  // One model for each type (24/12/2026), so nothing to choose, unless the firm shows one of its own again. A draft goes on
  // with the one it was written from, even a former one.
  const offered = [...definition.templates.filter((item) => !hiddenModels.has(`${type}:${item.id}`)), ...own];
  const former = resume && !isOwnTemplate(resume.templateId) && !offered.some((item) => item.id === resume.templateId) && modelLabel(resume.templateId);
  const models: Template[] = [
    ...(former ? [{ id: resume.templateId, label: former, hint: 'Modèle de ce brouillon', lines: [] }] : []),
    ...(offered.length > 0 || former ? offered : definition.templates),
  ];
  const [templateId, setTemplateId] = useState(resume?.templateId ?? models[0]!.id);
  const quote = type === 'QUOTE';
  // A quote may go to someone who is not a creditor yet (question 299): typed here, kept with it.
  const [clientId, setClientId] = useState(
    resume ? (resume.clientId ?? PROSPECT) : ((data.clients.find((item) => item.name === copy?.client) ?? data.clients[0])?.id ?? (quote ? PROSPECT : '')),
  );
  const [prospect, setProspect] = useState(resume?.prospect ? { ...resume.prospect, siren: resume.prospect.siren ?? '' } : EMPTY_PROSPECT);
  const toProspect = quote && clientId === PROSPECT;
  const prospectSiren = prospect.siren.replace(/\s/gu, '');
  const prospectWrong = toProspect && prospectSiren !== '' && !/^\d{9}$/u.test(prospectSiren) ? 'Le SIREN compte 9 chiffres.' : undefined;
  // A draft whose template was hidden or removed since: the first one.
  const template = models.find((item) => item.id === templateId) ?? models[0]!;
  const [lines, setLines] = useState<BillingLine[]>(
    resume
      ? resume.lines.map((line) => ({ label: line.label, quantity: String(line.quantity).replace('.', ','), unitPrice: typedAmount(line.unitPrice) }))
      : // The list only holds the total with VAT: the copy starts from the amount before VAT.
        copy?.amount
        ? [{ label: copy.subject, quantity: '1', unitPrice: (Math.round(copy.amount / 1.2) / 100).toFixed(2).replace('.', centsMark()) }]
        : firmLines(template.lines),
  );
  const [draftId, setDraftId] = useState<string | null>(resume?.id ?? null);
  const dueOn = daysAfter(todayInParis(), 30);
  const [terms, setTerms] = useState(resume?.terms?.length ? resume.terms : CONTRACT_TERMS);
  const client = toProspect
    ? {
        id: '',
        name: prospect.name || 'Prospect',
        legal: prospect.name || 'Prospect à renseigner',
        siren: /^\d{9}$/u.test(prospectSiren) ? prospectSiren.replace(/(\d{3})(?=\d)/gu, '$1 ') : '',
        address: prospect.address,
        signer: prospect.signer,
      }
    : (data.clients.find((item) => item.id === clientId) ?? data.clients[0] ?? NO_CLIENT);
  const contract = type === 'CONTRACT';
  const parsed = lines.map((line) => ({ quantity: Number(line.quantity.replace(',', '.')) || 0, unitPrice: parseCents(line.unitPrice) ?? 0 }));
  const totals = billingTotals(parsed);
  const typedLines = parsed.map((line, index) => ({ ...line, label: lines[index]?.label.trim() ?? '' }));
  // A line left blank is not kept; one with a price needs a name.
  const unnamed = contract ? -1 : typedLines.findIndex((line) => !line.label && line.unitPrice !== 0);
  const number = data.nextNumbers[type] ?? '';
  const term = (id: string) => terms.find((item) => item.id === id)?.value ?? '';
  const subject = contract
    ? `${template.label} entre Legarec et ${softCapitals(client.legal)}`
    : type === 'INVOICE'
      ? // What it is about: its lines, as the list says it once issued.
        [...new Set(lines.map((line) => line.label.trim()).filter(Boolean))].join(' · ')
      : template.label;
  const dates = contract ? readContractTerms(terms) : null;
  const validUntil = daysAfter(todayInParis(), 30);
  const update = (index: number, patch: Partial<BillingLine>) =>
    setLines((before) => before.map((line, position) => (position === index ? { ...line, ...patch } : line)));
  const save = async (draft: boolean) => {
    const saved = await change('/billing', {
      body: {
        type,
        templateId: template.id,
        clientId: toProspect ? null : clientId,
        ...(toProspect
          ? { prospect: { name: prospect.name.trim(), address: prospect.address.trim(), siren: prospectSiren || null, signer: prospect.signer.trim() } }
          : {}),
        lines: contract ? [] : typedLines.filter((line) => line.label || line.unitPrice !== 0),
        terms: contract ? terms : [],
        draft,
        draftId,
        ...(draft || contract ? {} : { expectedGross: totals.gross }),
      },
      schema: billingSaved,
    });
    // Saved again, the same draft is replaced, never doubled.
    if (draft) setDraftId(saved.id);
    return saved;
  };
  const issue = () =>
    confirm({
      title:
        type === 'INVOICE'
          ? `Émettre la facture ${number} ?`
          : type === 'QUOTE'
            ? `Émettre le devis ${number} pour ${companyName(client.name, client.legal)} ?`
            : `Émettre le contrat ${number} ?`,
      body:
        type === 'INVOICE'
          ? 'Elle ne pourra plus être modifiée : une erreur se corrige avec un avoir. Vous l’envoyez ensuite depuis la liste.'
          : type === 'QUOTE'
            ? 'Il ne pourra plus être modifié. Notez ensuite la réponse du client dans la liste.'
            : 'Il ne pourra plus être modifié. Il se signe sur papier ; notez ensuite la date dans la liste, avec « Marquer signé ».',
      confirmLabel: definition.issue,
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
            { k: 'Objet', v: subject },
            { k: 'Total HT', v: money(totals.net) },
            { k: 'Total TTC', v: money(totals.gross) },
            ...(type === 'INVOICE' ? [{ k: 'À payer avant le', v: formatDate(dueOn) }] : []),
            ...(quote ? [{ k: 'Valable jusqu’au', v: formatDate(validUntil) }] : []),
          ],
      onConfirm: async () => {
        let made: { number: string | null };
        try {
          made = await save(false);
        } catch (problem) {
          const refusal = refusalOf(problem, type);
          if (!refusal) throw problem;
          toast({ message: refusal, tone: 'danger' });
          return;
        }
        toast({ message: `${definition.label} ${made.number ?? number} ${type === 'INVOICE' ? 'émise' : 'émis'}.` });
        onClose();
      },
    });
  const document = useDocument(
    '/billing/preview',
    toProspect || clientId
      ? {
          type,
          templateId: template.id,
          clientId: toProspect ? null : clientId,
          ...(toProspect
            ? {
                prospect: {
                  name: prospect.name.trim() || 'Prospect à renseigner',
                  address: prospect.address.trim(),
                  siren: /^\d{9}$/u.test(prospectSiren) ? prospectSiren : null,
                  signer: prospect.signer.trim(),
                },
              }
            : {}),
          lines: contract ? [] : typedLines,
          terms: contract ? terms : [],
          ...(number ? { number } : {}),
        }
      : null,
  );
  const { words } = document;
  const title = `${definition.label} ${number}`.trim();
  const names = NAMES[type];
  // The lines under the name of the client, as printed; those of the list until the page of this client is written.
  const [printedName, ...printed] = words?.client ?? [];
  const clientLines =
    printed.length > 0 && plain(printedName) === plain(client.legal)
      ? printed
      : [client.address, client.siren && `SIREN ${sirenText(client.siren)}`, client.siren && `TVA ${vatNumber(client.siren)}`].filter(Boolean);
  const incomplete = toProspect && (!prospect.name.trim() || Boolean(prospectWrong));
  const reason = incomplete
    ? prospectWrong
      ? undefined
      : 'Indiquez le nom du client.'
    : contract
      ? !clientId
        ? 'Choisissez un créancier.'
        : !dates
          ? 'Remplissez toutes les conditions.'
          : undefined
      : unnamed >= 0
        ? `Nommez la ligne ${unnamed + 1}.`
        : totals.net <= 0
          ? 'Indiquez un prix.'
          : undefined;
  const { sheet, focusOn, onLineKey } = useSheetKeys();
  const addLine = () => {
    focusOn(cellOf(lines.length, 'label'));
    setLines((before) => [...before, NEW_LINE]);
  };
  const removeLine = (index: number) => {
    // The focus goes to the line that takes its place, or the one before; never back to the top of the page.
    focusOn(lines.length > 1 ? cellOf(Math.min(index, lines.length - 2), 'label') : '[data-add] button');
    setLines((before) => before.filter((_, position) => position !== index));
  };
  const saveDraft = () =>
    void save(true).then(
      () => toast({ message: `Brouillon enregistré pour ${companyName(client.name, client.legal)}. Vous seul le voyez.` }),
      (problem: unknown) => toast({ message: refusalOf(problem, type) ?? 'L’enregistrement a échoué. Réessayez.', tone: 'danger' }),
    );
  return (
    <>
      {models.length > 1 && (
        <ChoixCartes
          label="Modèle"
          layout="grid"
          value={template.id}
          options={models.map((item) => ({ value: item.id, label: item.label, hint: item.hint }))}
          onChange={(id) => {
            const item = models.find((entry) => entry.id === id);
            if (!item) return;
            setTemplateId(item.id);
            if (item.lines.length > 0) setLines(firmLines(item.lines));
          }}
        />
      )}
      <DocumentAlerts document={document} />
      <div className={css.workspace}>
        <Feuille label={`${definition.label} à remplir`}>
          <div ref={sheet} className={css.content}>
            <SheetHead
              kind={definition.label}
              numberLabel={names.number}
              number={number}
              words={words}
              days={type === 'INVOICE' ? [{ label: 'À payer avant le', day: dueOn }] : quote ? [{ label: 'Valable jusqu’au', day: validUntil }] : []}
            />
            <Parties names={names.parties} issuer={words?.issuer ?? [data.firm.name, data.firm.address, data.firm.phone]}>
              {/* A list to search (20/12/2026): the firm may have many creditors. */}
              <ChampChoix
                label="Choisir le client"
                hideLabel
                required={!quote}
                value={clientId}
                placeholder="Choisir le client"
                options={[
                  ...data.clients.map((item) => ({ value: item.id, label: companyName(item.name, item.legal) })),
                  ...(quote ? [{ value: PROSPECT, label: 'Nouveau prospect…' }] : []),
                ]}
                onChange={setClientId}
              />
              {toProspect ? (
                <div className={css.stack}>
                  <Champ label="Raison sociale" required maxLength={200} value={prospect.name} onChange={(name) => setProspect({ ...prospect, name })} />
                  <Champ label="Adresse" maxLength={300} value={prospect.address} onChange={(address) => setProspect({ ...prospect, address })} />
                  <Champ
                    label="SIREN"
                    mask="siren"
                    optional
                    error={prospectWrong}
                    value={prospect.siren}
                    onChange={(siren) => setProspect({ ...prospect, siren })}
                  />
                  <Champ
                    label="Signataire"
                    maxLength={200}
                    placeholder="Nom et fonction"
                    value={prospect.signer}
                    onChange={(signer) => setProspect({ ...prospect, signer })}
                  />
                </div>
              ) : (
                <PartyLines lines={clientLines} />
              )}
            </Parties>
            {contract ? (
              <div className={css.fields}>
                <h3>Conditions à remplir</h3>
                <div className={css.terms}>
                  {terms.map((item) => (
                    <ContractTermField
                      key={item.id}
                      id={item.id}
                      label={item.label}
                      value={item.value}
                      onChange={(value) => setTerms(terms.map((entry) => (entry.id === item.id ? { ...entry, value } : entry)))}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <>
                <Words blocks={words?.before ?? []} waiting={document.waiting} />
                <div className={css.editor} onKeyDown={(event) => onLineKey(event, lines.length, addLine)}>
                  <div className={css.lines}>
                    {lines.length > 0 && (
                      <div aria-hidden className={`${css.line} ${css.lineHead}`}>
                        <span>Désignation</span>
                        <span>Qté</span>
                        <span>Prix HT</span>
                        <span>TVA</span>
                        <span>Total HT</span>
                        <span className={css.gap} />
                      </div>
                    )}
                    {lines.map((line, index) => (
                      <div key={index} data-line={index} className={css.line}>
                        <div data-cell="label">
                          <Champ
                            label={`Désignation, ligne ${index + 1}`}
                            hideLabel
                            placeholder="Désignation"
                            maxLength={200}
                            value={line.label}
                            onChange={(label) => update(index, { label })}
                          />
                        </div>
                        <div data-cell="quantity">
                          <span aria-hidden className={css.caption}>
                            Qté
                          </span>
                          <ChampNombre
                            label={`Quantité, ligne ${index + 1}`}
                            hideLabel
                            allowDecimal
                            min={0}
                            max={99999}
                            value={line.quantity}
                            // Three decimals at most, as the document prints them.
                            onChange={(quantity) => update(index, { quantity: quantity.replace(/([.,]\d{3})\d+$/u, '$1') })}
                          />
                        </div>
                        <div data-cell="price">
                          <span aria-hidden className={css.caption}>
                            Prix HT
                          </span>
                          <ChampNombre
                            label={`Prix unitaire HT, ligne ${index + 1}`}
                            hideLabel
                            kind="amount"
                            min={0}
                            suffix="€"
                            value={line.unitPrice}
                            onChange={(unitPrice) => update(index, { unitPrice })}
                            // « 1200,5 » or « 1200.5 » is written as an amount: « 1 200.50 ».
                            onBlur={() => {
                              const cents = parseCents(line.unitPrice);
                              if (cents !== null) update(index, { unitPrice: typedAmount(cents) });
                            }}
                          />
                        </div>
                        <span className={`${css.amount} ${css.rate}`}>20 %</span>
                        <div className={css.amount}>
                          <span aria-hidden className={css.caption}>
                            Total HT
                          </span>
                          <span aria-label={`Total HT, ligne ${index + 1}`}>
                            {money(Math.round((parsed[index]?.quantity ?? 0) * (parsed[index]?.unitPrice ?? 0)))}
                          </span>
                        </div>
                        <div className={css.remove}>
                          <Bouton variant="ghost" icon="x" iconOnly label={`Supprimer la ligne ${index + 1}`} onPress={() => removeLine(index)} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className={css.under} data-add>
                    <Bouton variant="secondary" size="sm" label="Ajouter une ligne" onPress={addLine} />
                    <span className={`${layout.hint} ${css.keys}`}>Touche Entrée : ligne suivante</span>
                  </div>
                </div>
                <Totals
                  rows={[
                    { label: 'Total HT', value: money(totals.net) },
                    { label: 'TVA 20 %', value: money(totals.gross - totals.net) },
                  ]}
                  grand={{ label: type === 'INVOICE' ? 'Net à payer TTC' : 'Total TTC', value: money(totals.gross) }}
                />
              </>
            )}
            <WordsLoading document={document} />
            <Words blocks={words?.after ?? []} waiting={document.waiting} />
            {words && words.signatures.length > 0 && (
              <div className={css.signatures}>
                {words.signatures.map((lines, index) => (
                  <div key={index}>
                    {lines.map((line, position) => (
                      <span key={position}>{line}</span>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Feuille>
        <SheetSide
          total={contract ? undefined : { label: 'Total TTC', value: money(totals.gross) }}
          reason={reason}
          draft={<Bouton variant="secondary" label="Enregistrer le brouillon" disabled={incomplete || unnamed >= 0} onPress={saveDraft} />}
          issue={<Bouton label={definition.issue} disabled={incomplete || Boolean(reason)} onPress={issue} />}
        >
          <DocumentButton title={title} document={document} />
          {isOwnTemplate(template.id) && (
            <Bouton variant="link" size="sm" label={`Modifier le modèle « ${template.label} »`} href={`/parametres/modeles/${template.id}`} />
          )}
          {type === 'INVOICE' && <span className={layout.hint}>La commission du mois se facture au reversement, pas ici.</span>}
        </SheetSide>
      </div>
    </>
  );
}
