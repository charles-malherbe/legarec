import {
  billingData,
  BILLING_MODEL_OF,
  billingTotals,
  companyName,
  formatCents,
  formatDate,
  formatLongDate,
  fullName,
  parseCents,
  sirenText,
  softCapitals,
  vatNumber,
  type BillingData,
  type BillingLine,
  type BillingType,
  type CreditNoteDraft,
  creditNotesData,
  templatesData,
} from '@legarec/contracts';
import { Badge, Bouton, Carte, Champ, EtatListe, LienTelephone, PageHeader, Tableau, Toolbar, useConfirm, useToast } from '@legarec/ui';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import { listState, matches } from '../../shared/listState';
import { ContractTermField } from './BillingFields';
import css from './Billing.module.css';
import { CONTRACT_TERMS, TYPES } from './templates';
import { useBillingPdf, useSendDocument } from './billingPdf';
import { CreditNoteCreator, creditNotePrefill, creditNoteRows, CreditNotesList } from './CreditNotes';

const TABS: [BillingType, string][] = [
  ['INVOICE', 'Factures'],
  ['QUOTE', 'Devis'],
  ['CONTRACT', 'Contrats'],
];
/** Tab and type « Avoir », added after the others (question 69, V4). */
type Kind = BillingType | 'CREDIT_NOTE';
const LIST_TABS: [Kind, string][] = [...TABS, ['CREDIT_NOTE', 'Avoirs']];
const CHOICES: [Kind, string, string][] = [
  ...TABS.map(([id]): [Kind, string, string] => [id, TYPES[id].label, TYPES[id].hint]),
  ['CREDIT_NOTE', 'Avoir', 'Corrige une facture émise'],
];

/** No creditor recorded yet: the preview stays empty rather than failing. */
const NO_CLIENT: BillingData['clients'][number] = { id: '', name: '', legal: '', siren: '', address: '', signer: '' };
/** « Claire Besson, directrice financière » → « Claire BESSON, directrice financière »; « Signataire à compléter » as written. */
const signerText = (signer: string) => {
  const [name = '', ...rest] = signer.split(', ');
  return [/^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(name.trim()) ? fullName(name) : name, ...rest].join(', ');
};
/** The API creates no invoice, quote nor contract from a template yet (questions 195 and 196): said as it is. */
const NOT_AVAILABLE = 'La création depuis un modèle n’est pas encore disponible : aucun document n’a été créé.';
const notAvailable = (problem: unknown) => problem instanceof ApiError && (problem.body as { code?: string } | null)?.code === 'NOT_AVAILABLE';

type Copy = { client: string; subject: string; amount: number | null };
type Seed = { key: number; type: Kind; copy?: Copy; invoice?: string; reason?: string; commission?: number; draft?: CreditNoteDraft };

export function BillingPage() {
  const toast = useToast();
  const { fetchPdf, pending } = useBillingPdf();
  const sending = useSendDocument();
  const { data, isPending, error, refetch } = useApi(billingData, '/billing');
  // Read with the page, so that a model hidden in Paramètres › Modèles is never offered, even for an instant.
  // A model removed there is no longer in the list (05/12/2026): it is not offered either.
  const listed = useApi(templatesData, '/templates').data?.items;
  const hiddenModels = new Set(
    listed ? Object.entries(BILLING_MODEL_OF).flatMap(([id, model]) => (listed.some((item) => item.id === id && !item.hidden) ? [] : [model])) : [],
  );
  // « Préparer l'avoir » from Facturation › Reversements: the credit note opens on the invoice of that remittance.
  const location = useLocation();
  const navigate = useNavigate();
  const [prefill] = useState(() => creditNotePrefill(location.state));
  useEffect(() => {
    // Read once: going back or reloading the page does not prepare it again.
    if (prefill) void navigate(location.pathname + location.search, { replace: true, state: null });
  }, [prefill, navigate, location.pathname, location.search]);
  const [creating, setCreating] = useState(true);
  const [tab, setTab] = useState<Kind>(prefill ? 'CREDIT_NOTE' : 'INVOICE');
  const [query, setQuery] = useState('');
  const [client, setClient] = useState('all');
  const [status, setStatus] = useState('all');
  const [seed, setSeed] = useState<Seed>(
    prefill ? { key: 0, type: 'CREDIT_NOTE', invoice: prefill.invoice, reason: prefill.reason, commission: prefill.commission } : { key: 0, type: 'INVOICE' },
  );
  const credits = creditNoteRows(useApi(creditNotesData, '/credit-notes').data);
  const documents = data?.documents ?? [];
  const open = (next: Omit<Seed, 'key'>) => {
    setSeed({ ...next, key: seed.key + 1 });
    setCreating(true);
  };
  const rows = documents.filter(
    (item) =>
      item.type === tab &&
      (client === 'all' || item.client === client) &&
      (status === 'all' || item.status === status) &&
      matches(query, item.number, item.client, item.idLine, item.subject),
  );
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucun document',
    emptyText: 'Créez une facture, un devis ou un contrat depuis un modèle.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });
  return (
    <>
      <PageHeader
        title="Facturation"
        loading={isPending}
        description="Factures, devis et contrats du cabinet envers ses créanciers et prospects · créés à partir de modèles"
        statsLabel="Facturation du cabinet"
        stats={data?.stats ?? []}
        actions={[
          { label: 'Modèles', href: '/parametres/modeles' },
          { label: 'Reversements', href: '/facturation/reversements' },
          {
            label: creating ? 'Fermer la création' : '+ Créer depuis un modèle',
            primary: !creating,
            kbd: 'N',
            expanded: creating,
            onPress: () => setCreating(!creating),
          },
        ]}
      />
      {!data && (
        <div className={layout.card}>
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </div>
      )}
      {data && creating && (
        <Creator
          hiddenModels={hiddenModels}
          key={`${seed.key}`}
          data={data}
          seed={seed}
          onClose={() => setCreating(false)}
          onIssued={() => {
            setCreating(false);
            setTab('CREDIT_NOTE');
          }}
        />
      )}
      <Toolbar
        label="Filtrer les documents"
        tabsLabel="Type de document"
        placeholder="N°, client, SIREN…"
        query={query}
        onQuery={setQuery}
        tabs={LIST_TABS.map(([id, label]) => ({
          label,
          count: id === 'CREDIT_NOTE' ? credits.length : documents.filter((item) => item.type === id).length,
          selected: id === tab,
          pick: () => {
            setTab(id);
            setStatus('all');
          },
        }))}
        filters={[
          {
            label: 'Client',
            value: client,
            options: [
              { value: 'all', label: 'Tous les clients' },
              ...[...new Set(tab === 'CREDIT_NOTE' ? credits.map((item) => item.client) : documents.map((item) => item.client))].map((value) => ({
                value,
                label: companyName(value),
              })),
            ],
            onChange: setClient,
          },
          {
            label: 'Statut',
            value: status,
            options: [
              { value: 'all', label: 'Tous les statuts' },
              ...[
                ...new Set(
                  tab === 'CREDIT_NOTE' ? credits.map((item) => item.status) : documents.filter((item) => item.type === tab).map((item) => item.status),
                ),
              ].map((value) => ({ value, label: value })),
            ],
            onChange: setStatus,
          },
        ]}
      />
      {tab === 'CREDIT_NOTE' ? (
        <CreditNotesList
          query={query}
          client={client}
          status={status}
          onResume={(draft) => open({ type: 'CREDIT_NOTE', draft })}
          onClear={() => setQuery('')}
        />
      ) : (
        <Carte title={TABS.find(([id]) => id === tab)?.[1]} description={`${rows.length} documents`} padding="none">
          <Tableau
            caption="Documents"
            hideCaption
            tight
            bordered={false}
            rows={rows}
            rowId={(row) => row.id}
            state={state}
            columns={[
              { key: 'number', label: 'Numéro', value: (row) => ({ text: row.number, strong: true }) },
              { key: 'client', label: 'Client', value: (row) => ({ text: companyName(row.client), sub: row.idLine }) },
              { key: 'subject', label: 'Objet', value: (row) => row.subject },
              { key: 'date', label: 'Date', sortValue: (row) => row.date, value: (row) => formatDate(row.date) },
              {
                key: 'amount',
                label: tab === 'CONTRACT' ? 'Durée' : 'Montant TTC',
                align: 'right',
                value: (row) => ({ text: row.amount === null ? (row.duration ?? '—') : formatCents(row.amount, { decimals: 'always' }), strong: true }),
              },
              { key: 'status', label: 'Statut', render: (row) => <Badge label={row.status} tone={row.tone} /> },
              {
                key: 'actions',
                label: 'Actions',
                render: (row) => (
                  <span className={css.actions}>
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="PDF"
                      ariaLabel={`PDF ${row.number}`}
                      // Invoices only: quotes and contracts have no table yet (questions 195 and 196).
                      disabled={row.type !== 'INVOICE' || row.status === 'Brouillon'}
                      loading={pending === row.id}
                      onPress={() => void fetchPdf(row.id)}
                    />
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="Envoyer"
                      icon="send"
                      ariaLabel={`Envoyer ${row.number} au créancier`}
                      disabled={row.type !== 'INVOICE' || row.status === 'Brouillon'}
                      loading={sending.pending === row.id}
                      onPress={() => void sending.send(row.id, 'INVOICE')}
                    />
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="Dupliquer"
                      ariaLabel={`Dupliquer ${row.number}`}
                      onPress={() => {
                        open({ type: row.type, copy: { client: row.client, subject: row.subject, amount: row.amount } });
                        toast({ message: `Copie de ${row.number} ouverte dans le créateur.` });
                      }}
                    />
                    {row.type === 'INVOICE' && row.status !== 'Brouillon' && (
                      <Bouton
                        variant="secondary"
                        size="sm"
                        label="Avoir"
                        ariaLabel={`Avoir sur ${row.number}`}
                        disabled={row.status === 'Annulée par avoir'}
                        onPress={() => open({ type: 'CREDIT_NOTE', invoice: row.number })}
                      />
                    )}
                  </span>
                ),
              },
            ]}
          />
        </Carte>
      )}
    </>
  );
}

/** « Créer depuis un modèle »: the type first; an « Avoir » corrects an invoice already issued. */
function Creator({
  data,
  seed,
  hiddenModels,
  onClose,
  onIssued,
}: {
  data: BillingData;
  seed: Seed;
  hiddenModels: Set<string>;
  onClose: () => void;
  onIssued: () => void;
}) {
  const [type, setType] = useState<Kind>(seed.type);
  const picker = (
    <fieldset className={css.fieldset}>
      <legend>1. Type de document</legend>
      <div className={css.types}>
        {CHOICES.map(([id, label, hint]) => (
          <button key={id} type="button" className={css.choice} aria-pressed={type === id} onClick={() => setType(id)}>
            <strong>{label}</strong>
            <span className={layout.hint}>{hint}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
  if (type === 'CREDIT_NOTE')
    return (
      <CreditNoteCreator
        typePicker={picker}
        invoiceNumber={seed.invoice}
        reason={seed.reason}
        commission={seed.commission}
        draft={seed.draft}
        onClose={onClose}
        onIssued={onIssued}
      />
    );
  return (
    <DocumentCreator
      key={type}
      data={data}
      type={type}
      copy={type === seed.type ? seed.copy : undefined}
      hiddenModels={hiddenModels}
      picker={picker}
      onClose={onClose}
    />
  );
}

function DocumentCreator({
  data,
  type,
  copy,
  hiddenModels,
  picker,
  onClose,
}: {
  data: BillingData;
  type: BillingType;
  copy?: Copy;
  hiddenModels: Set<string>;
  picker: React.ReactNode;
  onClose: () => void;
}) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const definition = TYPES[type];
  // A model hidden in Paramètres › Modèles is not offered; each type keeps at least one (the commission invoice is never hidden).
  const models = definition.templates.filter((item) => !hiddenModels.has(`${type}:${item.id}`));
  const [templateId, setTemplateId] = useState(models[0]!.id);
  const [clientId, setClientId] = useState((data.clients.find((item) => item.name === copy?.client) ?? data.clients[0])?.id ?? '');
  const template = models.find((item) => item.id === templateId) ?? models[0]!;
  const [lines, setLines] = useState<BillingLine[]>(
    // The list only holds the total with VAT: the copy starts from the amount before VAT.
    copy?.amount ? [{ label: copy.subject, quantity: '1', unitPrice: (Math.round(copy.amount / 1.2) / 100).toFixed(2).replace('.', ',') }] : template.lines,
  );
  const [terms, setTerms] = useState(CONTRACT_TERMS);
  const client = data.clients.find((item) => item.id === clientId) ?? data.clients[0] ?? NO_CLIENT;
  const contract = type === 'CONTRACT';
  const parsed = lines.map((line) => ({ quantity: Number(line.quantity.replace(',', '.')) || 0, unitPrice: parseCents(line.unitPrice) ?? 0 }));
  const totals = billingTotals(parsed);
  const number = data.nextNumbers[type] ?? '';
  const term = (id: string) => terms.find((item) => item.id === id)?.value ?? '';
  const subject = contract
    ? `${template.label} entre Legarec et ${softCapitals(client.legal)}`
    : `${template.label}${template.id === 'commission' ? ' · novembre 2026' : ''}`;
  const idLine = client.siren ? `SIREN ${sirenText(client.siren)} · TVA ${vatNumber(client.siren)}` : 'SIREN à renseigner (9 chiffres)';
  const money = (value: number) => formatCents(value, { decimals: 'always' });
  const update = (index: number, patch: Partial<BillingLine>) => setLines(lines.map((line, position) => (position === index ? { ...line, ...patch } : line)));
  const save = async (draft: boolean) =>
    change('/billing', {
      body: {
        type,
        templateId: template.id,
        clientId,
        lines: contract ? [] : parsed.map((line, index) => ({ ...line, label: lines[index]?.label ?? '' })),
        terms: contract ? terms : [],
        draft,
      },
    });
  const issue = () =>
    confirm({
      title:
        type === 'INVOICE'
          ? `Émettre la facture ${number} ?`
          : type === 'QUOTE'
            ? `Envoyer le devis à ${companyName(client.name, client.legal)} ?`
            : 'Envoyer le contrat pour signature ?',
      body:
        type === 'INVOICE'
          ? 'Le numéro devient définitif et la facture ne peut plus être modifiée : toute correction passera par un avoir. Elle est envoyée par e-mail (Resend) et ajoutée à l’espace du créancier.'
          : type === 'QUOTE'
            ? 'Le devis est envoyé par e-mail avec un lien de signature électronique, valable 30 jours.'
            : 'Les deux signataires reçoivent un lien de signature électronique. Le contrat s’applique dès la seconde signature.',
      confirmLabel: definition.issue,
      details: contract
        ? [
            { k: 'Modèle', v: template.label },
            { k: 'Créancier', v: softCapitals(client.legal) },
            { k: 'Signataires', v: `${signerText(client.signer)} ; ${signerText(data.firm.signer)}` },
            { k: 'Taux', v: term('rate') },
          ]
        : [
            { k: 'Client', v: client.siren ? `${softCapitals(client.legal)} · SIREN ${sirenText(client.siren)}` : softCapitals(client.legal) },
            { k: 'Objet', v: subject },
            { k: 'Total HT', v: money(totals.net) },
            { k: 'Total TTC', v: money(totals.gross) },
          ],
      onConfirm: async () => {
        try {
          await save(false);
        } catch (problem) {
          if (!notAvailable(problem)) throw problem;
          toast({ message: NOT_AVAILABLE, tone: 'danger' });
          return;
        }
        toast({ message: type === 'INVOICE' ? `Facture ${number} émise.` : 'Document envoyé.' });
        onClose();
      },
    });
  return (
    <Carte
      title="Créer depuis un modèle"
      description="Choisissez le type, le modèle et le client : l'aperçu se met à jour au fur et à mesure."
      actionLabel="Fermer"
      onAction={onClose}
    >
      <div className={css.creator}>
        <div className={layout.stack}>
          {picker}
          <fieldset className={css.fieldset}>
            <legend>2. Modèle</legend>
            {models.map((item) => (
              <label key={item.id} className={css.choice} data-on={item.id === template.id || undefined}>
                <span className={layout.inline}>
                  <input
                    type="radio"
                    name="modele"
                    checked={item.id === template.id}
                    onChange={() => {
                      setTemplateId(item.id);
                      setLines(item.lines);
                    }}
                  />
                  <strong>{item.label}</strong>
                </span>
                <span className={layout.hint}>{item.hint}</span>
              </label>
            ))}
          </fieldset>
          <Champ
            label="3. Client"
            type="select"
            value={clientId}
            options={data.clients.map((item) => ({ value: item.id, label: companyName(item.name, item.legal) }))}
            help={idLine}
            onChange={setClientId}
          />
          {contract ? (
            <fieldset className={css.fieldset}>
              <legend>4. Conditions</legend>
              {terms.map((item) => (
                <ContractTermField
                  key={item.id}
                  id={item.id}
                  label={item.label}
                  value={item.value}
                  onChange={(value) => setTerms(terms.map((entry) => (entry.id === item.id ? { ...entry, value } : entry)))}
                />
              ))}
            </fieldset>
          ) : (
            <fieldset className={css.fieldset}>
              <legend>4. Lignes</legend>
              {lines.length > 0 && (
                <div aria-hidden className={`${css.line} ${css.lineHead}`}>
                  <span>Désignation</span>
                  <span>Quantité</span>
                  <span>Prix unitaire HT</span>
                  <span className={css.right}>Total HT</span>
                  <span />
                </div>
              )}
              {lines.map((line, index) => (
                <div key={index} className={css.line}>
                  <Champ
                    label={`Désignation, ligne ${index + 1}`}
                    hideLabel
                    placeholder="Désignation"
                    maxLength={200}
                    value={line.label}
                    onChange={(label) => update(index, { label })}
                  />
                  <Champ
                    label={`Quantité, ligne ${index + 1}`}
                    hideLabel
                    inputMode="decimal"
                    maxLength={8}
                    value={line.quantity}
                    onChange={(quantity) => update(index, { quantity: quantity.replace(/[^\d,.]/gu, '') })}
                  />
                  <Champ
                    label={`Prix unitaire HT, ligne ${index + 1}`}
                    hideLabel
                    inputMode="decimal"
                    maxLength={12}
                    suffix="€"
                    value={line.unitPrice}
                    onChange={(unitPrice) => update(index, { unitPrice: unitPrice.replace(/[^\d,.\s]/gu, '') })}
                    // « 1200,5 » is written as an amount: « 1 200,50 ».
                    onBlur={() => {
                      const cents = parseCents(line.unitPrice);
                      if (cents !== null) update(index, { unitPrice: formatCents(cents, { decimals: 'always' }).replace(/\s?€$/u, '') });
                    }}
                  />
                  <span className={`${css.right} ${css.lineTotal}`} aria-label={`Total HT, ligne ${index + 1}`}>
                    {money(Math.round((parsed[index]?.quantity ?? 0) * (parsed[index]?.unitPrice ?? 0)))}
                  </span>
                  <Bouton
                    variant="secondary"
                    icon="x"
                    iconOnly
                    label={`Supprimer la ligne ${index + 1}`}
                    onPress={() => setLines(lines.filter((_, position) => position !== index))}
                  />
                </div>
              ))}
              <div className={layout.between}>
                <Bouton
                  variant="link"
                  size="sm"
                  label="+ Ajouter une ligne"
                  onPress={() => setLines([...lines, { label: 'Nouvelle ligne', quantity: '1', unitPrice: '0' }])}
                />
                <span className={layout.hint}>
                  Total HT {money(totals.net)} · TVA 20 % · Total TTC {money(totals.gross)}
                </span>
              </div>
            </fieldset>
          )}
          <div className={layout.end}>
            <Bouton
              variant="secondary"
              label="Enregistrer le brouillon"
              onPress={() =>
                void save(true).then(
                  () => toast({ message: `${definition.label} enregistré en brouillon pour ${companyName(client.name, client.legal)}.` }),
                  (problem: unknown) => toast({ message: notAvailable(problem) ? NOT_AVAILABLE : 'L’enregistrement a échoué. Réessayez.', tone: 'danger' }),
                )
              }
            />
            <Bouton label={definition.issue} disabled={!contract && (lines.length === 0 || totals.net <= 0)} onPress={issue} />
          </div>
        </div>
        <div className={css.paper}>
          <article aria-label="Aperçu du document" tabIndex={0} className={css.sheet}>
            <header className={css.docHead}>
              <span className={layout.text}>
                <strong className={css.firm}>{companyName(data.firm.name)}</strong>
                <span>Cabinet de recouvrement de créances</span>
                <span>
                  {data.firm.address} · <LienTelephone number={data.firm.phone} />
                </span>
                <span>
                  SIREN {sirenText(data.firm.siren)} · TVA {data.firm.vat}
                </span>
              </span>
              <span className={`${layout.text} ${css.right}`}>
                <strong className={css.kind}>{definition.label}</strong>
                {number && <span>{number} (provisoire)</span>}
                <span>Paris, le {formatLongDate(new Date())}</span>
              </span>
            </header>
            <div className={css.client}>
              <strong>{softCapitals(client.legal)}</strong>
              <span>{client.address}</span>
              <span>{idLine}</span>
            </div>
            <strong>Objet : {subject}</strong>
            {contract ? (
              <ol className={css.articles}>
                {[
                  [
                    'Objet',
                    'Le créancier confie à Legarec le recouvrement amiable de ses factures impayées, transmises par import ou depuis son espace en ligne.',
                  ],
                  [
                    'Rémunération',
                    `Commission de ${term('rate')} sur les sommes effectivement encaissées, et frais d’ouverture de ${term('fee')} par dossier.`,
                  ],
                  ['Reversements', 'Les sommes encaissées sont reversées chaque mois, déduction faite de la commission, avec un relevé détaillé.'],
                  ['Échéanciers', `Legarec peut accorder un échéancier ${term('plan')} ; au-delà, l’accord écrit du créancier est requis.`],
                  ['Durée', `À compter du ${term('start')}, pour ${term('term')}, résiliable avec un préavis de ${term('notice')}.`],
                  [
                    'Données personnelles',
                    'Legarec traite les données des dossiers en sous-traitant du créancier (article 28 du RGPD), et en responsable du traitement pour sa comptabilité, sa sécurité, son personnel et sa téléphonie.',
                  ],
                ].map(([title, text]) => (
                  <li key={title}>
                    <strong>{title}.</strong> {text}
                  </li>
                ))}
              </ol>
            ) : (
              <>
                <table className={css.table}>
                  <thead>
                    <tr>
                      <th scope="col">Désignation</th>
                      <th scope="col">Qté</th>
                      <th scope="col">PU HT</th>
                      <th scope="col">Total HT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, index) => (
                      <tr key={index}>
                        <td>{line.label}</td>
                        <td>{line.quantity}</td>
                        <td>{money(parsed[index]?.unitPrice ?? 0)}</td>
                        <td>{money(Math.round((parsed[index]?.quantity ?? 0) * (parsed[index]?.unitPrice ?? 0)))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <dl className={`${layout.facts} ${css.totals}`}>
                  <div>
                    <dt>Total HT</dt>
                    <dd>{money(totals.net)}</dd>
                  </div>
                  <div>
                    <dt>TVA 20 %</dt>
                    <dd>{money(totals.vat)}</dd>
                  </div>
                  <div>
                    <dt>Total TTC</dt>
                    <dd>{money(totals.gross)}</dd>
                  </div>
                </dl>
              </>
            )}
            {contract && (
              <div className={layout.between}>
                <span className={layout.text}>
                  <strong>Pour le créancier</strong>
                  <span>{signerText(client.signer)}</span>
                  <span>Signature électronique</span>
                </span>
                <span className={layout.text}>
                  <strong>Pour Legarec</strong>
                  <span>{signerText(data.firm.signer)}</span>
                  <span>Signature électronique</span>
                </span>
              </div>
            )}
            <p className={css.legal}>{definition.legal}</p>
          </article>
        </div>
      </div>
    </Carte>
  );
}
