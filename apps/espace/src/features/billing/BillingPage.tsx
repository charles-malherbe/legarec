import {
  billingData,
  centsMark,
  type BillingPeriod,
  billingPeriodDays,
  billingStatistics,
  BILLING_MODEL_OF,
  billingTotals,
  companyName,
  formatCents,
  withCentsMark,
  formatDate,
  formatLongDate,
  fullName,
  parseCents,
  sirenText,
  softCapitals,
  vatNumber,
  type BillingData,
  type BillingDraft,
  type BillingLine,
  billingSaved,
  isOwnTemplate,
  readContractTerms,
  todayInParis,
  type BillingType,
  type CreditNoteDraft,
  creditNotesData,
  templateDetail,
  templatesData,
} from '@legarec/contracts';
import {
  Badge,
  Bouton,
  Carte,
  Champ,
  ChampNombre,
  EtatListe,
  Identifiant,
  LienTelephone,
  PageHeader,
  Tableau,
  TexteIdentifiants,
  Toolbar,
  useConfirm,
  usePages,
  useToast,
  ChampChoix,
  ChoixCartes,
  type ChoixCarte,
  lazyPart,
} from '@legarec/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { z } from 'zod';
import { api, ApiError } from '../../app/api';
import { saveFile } from '@legarec/platform';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import { listState, matches } from '../../shared/listState';
import { ContractTermField } from './BillingFields';
import css from './Billing.module.css';
import { CONTRACT_TERMS, modelLabel, ownTemplates, TYPES, type Template } from './templates';
import { type Focus, inFocus, invoiceFigures } from './billingFigures';
import { PeriodBar } from './PeriodBar';
import { useBillingPdf, useSendDocument } from './billingPdf';
import { CreditNoteCreator, creditNotePrefill, creditNoteRows, CreditNotesList, FIRM_LABELS } from './CreditNotes';

const TABS: [BillingType, string][] = [
  ['INVOICE', 'Factures'],
  ['QUOTE', 'Devis'],
  ['CONTRACT', 'Contrats'],
];
/** Their library of charts is heavy: read when the page opens. */
const BillingCharts = lazyPart(() => import('./BillingCharts'), 'default', { ask: true });
/** Tab and type « Avoir », added after the others (question 69, V4). */
type Kind = BillingType | 'CREDIT_NOTE';
const LIST_TABS: [Kind, string][] = [...TABS, ['CREDIT_NOTE', 'Avoirs']];
const KIND_ICON = { INVOICE: 'invoice', QUOTE: 'quote', CONTRACT: 'contract', CREDIT_NOTE: 'credit-note' } as const;
const CHOICES: ChoixCarte[] = [
  ...TABS.map(([id]) => ({ value: id, label: TYPES[id].label, hint: TYPES[id].hint, icon: KIND_ICON[id] })),
  { value: 'CREDIT_NOTE', label: 'Avoir', hint: 'Corrige une facture émise', icon: KIND_ICON.CREDIT_NOTE },
];
const isKind = (value: string): value is Kind => value in KIND_ICON;

/** No creditor recorded yet: the preview stays empty rather than failing. */
const NO_CLIENT: BillingData['clients'][number] = { id: '', name: '', legal: '', siren: '', address: '', signer: '' };
/** « Claire Besson, directrice financière » → « Claire BESSON, directrice financière »; « Signataire à compléter » as written. */
const signerText = (signer: string) => {
  const [name = '', ...rest] = signer.split(', ');
  return [/^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(name.trim()) ? fullName(name) : name, ...rest].join(', ');
};
const problemOf = (problem: unknown) => (problem instanceof ApiError ? (problem.body as { code?: string; missing?: string[] } | null) : null);
/** How each type is named in a sentence: « la facture … émise », « le devis … émis ». */
const NAMED: Record<BillingType, { the: string; none: string }> = {
  INVOICE: { the: 'La facture a changé', none: 'Aucune facture n’a été émise' },
  QUOTE: { the: 'Le devis a changé', none: 'Aucun devis n’a été émis' },
  CONTRACT: { the: 'Le contrat a changé', none: 'Aucun contrat n’a été émis' },
};
/** What a refusal of the API says, once nothing was numbered; null when it is not one of these. */
function refusalOf(problem: unknown, type: BillingType = 'INVOICE'): string | null {
  const body = problemOf(problem);
  switch (body?.code) {
    case 'COMMISSION_BY_REMITTANCE':
      return 'La facture de commission est émise par le reversement : aucune facture n’a été créée.';
    case 'FIRM_INCOMPLETE':
      return `Identité du cabinet incomplète (${(body.missing ?? []).map((item) => FIRM_LABELS[item] ?? item).join(', ')}) : à saisir dans Paramètres › Cabinet. ${NAMED[type].none}.`;
    case 'CHANGED':
      return type === 'INVOICE'
        ? 'La facture a changé depuis l’affichage : rien n’a été fait. Vérifiez-la, puis recommencez.'
        : `${NAMED[type].the} depuis l’affichage, ou sa réponse est déjà notée : rien n’a été fait. Vérifiez-le, puis recommencez.`;
    case 'NOT_FOUND':
      return 'Ce brouillon ou ce client n’existe plus : rien n’a été fait.';
    case 'INVALID':
      return type === 'CONTRACT'
        ? 'Une condition du contrat est incomplète ou mal saisie (date d’effet, durée, préavis, taux, frais) : rien n’a été fait.'
        : 'Une valeur est incomplète ou mal saisie : rien n’a été fait.';
    default:
      return null;
  }
}
const money = (value: number) => formatCents(value, { decimals: 'always' });
/** Day `days` after an ISO day, as an ISO day. */
const daysAfter = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** The client chosen in the select when the quote is for someone who is not a creditor yet. */
const PROSPECT = 'prospect';
const EMPTY_PROSPECT = { name: '', address: '', siren: '', signer: '' };
/** The answer the row offers to note (question 299). */
type Answer = 'ACCEPTED' | 'REFUSED' | 'SIGNED';
const ANSWERS: Record<Answer, { label: string; day: string; status: string }> = {
  ACCEPTED: { label: 'Marquer accepté', day: 'Accepté le', status: 'Accepté' },
  REFUSED: { label: 'Marquer refusé', day: 'Refusé le', status: 'Refusé' },
  SIGNED: { label: 'Marquer signé', day: 'Date de la seconde signature', status: 'Signé' },
};
/** « brouillon de facture », « de devis », « de contrat ». */
const draftOf = (type: BillingType) => `de ${TYPES[type].label.toLowerCase()}`;
/** Typed amount, as the field shows it: « 1 200.50 », or « 1 200,50 » under the comma of the firm (14/12/2026). */
const typedAmount = (cents: number) => formatCents(cents, { decimals: 'always' }).replace(/\s?€$/u, '');
/**
 * The lines of a template, written as the firm writes its amounts (« Séparateur des centimes », 14/12/2026): the unit
 * price prefilled (« 4974.40 » or « 4974,40 ») and the amounts quoted in a label; the quantities are left as they are.
 */
const firmLines = (lines: BillingLine[]): BillingLine[] =>
  lines.map((line) => ({ ...line, label: withCentsMark(line.label), unitPrice: line.unitPrice.replace(/[.,](?=\d{1,2}$)/u, centsMark()) }));

type Copy = { client: string; subject: string; amount: number | null };
type Seed = {
  key: number;
  type: Kind;
  copy?: Copy;
  invoice?: string;
  reason?: string;
  commission?: number;
  draft?: CreditNoteDraft;
  /** A draft of invoice, quote or contract, taken up again (questions 298 and 299). */
  resume?: BillingDraft;
};
type Row = BillingData['documents'][number] & { draft?: BillingDraft };

const LoadingCard = () => (
  <Carte padding="none">
    <EtatListe kind="loading" />
  </Carte>
);

export function BillingPage() {
  const toast = useToast();
  const { fetchPdf, pending } = useBillingPdf();
  const sending = useSendDocument();
  const { data, isPending, error, refetch } = useApi(billingData, '/billing');
  const [{ period, back }, setPeriod] = useState<{ period: BillingPeriod; back: number }>({ period: 'year', back: 0 });
  const statisticsPath = `/billing/statistics?period=${period}&back=${back}`;
  // The figures of the former period stay while those of the next one are read, rather than the page jumping.
  const statistics = useQuery({ queryKey: [statisticsPath], queryFn: () => api(billingStatistics, statisticsPath), placeholderData: keepPreviousData });
  /** The invoices a figure counts, shown alone in the list. */
  const [focus, setFocus] = useState<Focus | null>(null);
  const [jump, setJump] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const creator = useRef<HTMLDivElement>(null);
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
  const [tab, setTabOnly] = useState<Kind>(prefill ? 'CREDIT_NOTE' : 'INVOICE');
  const [query, setQuery] = useState('');
  const [client, setClient] = useState('all');
  const [status, setStatus] = useState('all');
  const [seed, setSeed] = useState<Seed>(
    prefill ? { key: 0, type: 'CREDIT_NOTE', invoice: prefill.invoice, reason: prefill.reason, commission: prefill.commission } : { key: 0, type: 'INVOICE' },
  );
  const setTab = (next: Kind) => {
    setTabOnly(next);
    setFocus(null);
  };
  /** The list, on these rows alone, brought into view. */
  const showList = (next: { tab: Kind; focus?: Focus; client?: string }) => {
    setTabOnly(next.tab);
    setFocus(next.focus ?? null);
    setClient(next.client ?? 'all');
    setStatus('all');
    setQuery('');
    setJump(jump + 1);
  };
  useEffect(() => {
    if (jump > 0) list.current?.scrollIntoView({ block: 'start' });
  }, [jump]);
  // The statistics stand above the creator: opened on a document, it comes into view.
  const opened = seed.key > 0 || prefill !== null;
  const loaded = data !== undefined;
  useEffect(() => {
    if (opened && loaded) creator.current?.scrollIntoView({ block: 'start' });
  }, [opened, loaded, seed.key]);
  const today = todayInParis();
  const credits = creditNoteRows(useApi(creditNotesData, '/credit-notes').data);
  const change = useChange();
  const confirm = useConfirm();
  const [settling, setSettling] = useState<Row | null>(null);
  const [deciding, setDeciding] = useState<{ row: Row; answer: Answer } | null>(null);
  // The drafts are the caller's own: listed first, without a number.
  const drafts: Row[] = (data?.drafts ?? []).map((draft) => {
    const type = draft.type ?? 'INVOICE';
    return {
      id: draft.id,
      type,
      number: 'Brouillon',
      client: draft.client,
      idLine: 'sans numéro, visible de vous seul',
      subject: modelLabel(draft.templateId) ?? listed?.find((item) => item.id === draft.templateId)?.name ?? '',
      date: draft.updatedAt.slice(0, 10),
      amount: draft.amount,
      duration: null,
      status: 'Brouillon',
      tone: 'neutral',
      draft,
    };
  });
  const documents: Row[] = [...drafts, ...(data?.documents ?? [])];
  const removeDraft = (draft: BillingDraft) =>
    confirm({
      tone: 'danger',
      title: `Supprimer ce brouillon ${draftOf(draft.type ?? 'INVOICE')} ?`,
      body: 'Le brouillon n’a pas de numéro : rien n’est émis ni envoyé.',
      confirmLabel: 'Supprimer le brouillon',
      details: [{ k: 'Client', v: draft.client }, ...(draft.amount === null ? [] : [{ k: 'Montant TTC', v: money(draft.amount) }])],
      onConfirm: async () => {
        await change(`/billing/drafts/${draft.id}`, { method: 'DELETE' });
        toast({ message: 'Brouillon supprimé.' });
      },
    });
  // The template in service as a Word file (24/12/2026): written here, the library loaded at the first click only.
  const [writing, setWriting] = useState(false);
  const takeWord = async (kind: Kind) => {
    if (writing || !data) return;
    setWriting(true);
    try {
      const { WORD_MODELS, wordModel } = await import('./word');
      const model = WORD_MODELS[kind];
      saveFile(await wordModel(kind, await api(templateDetail, `/templates/${model.template}`), data.firm), model.file);
      toast({ message: 'Modèle Word téléchargé. Un document rempli dans Word n’est ni numéroté ni enregistré dans Legarec.' });
    } catch {
      toast({ message: 'Le modèle Word n’a pas pu être préparé. Réessayez.', tone: 'danger' });
    } finally {
      setWriting(false);
    }
  };
  const open = (next: Omit<Seed, 'key'>) => {
    setSeed({ ...next, key: seed.key + 1 });
    setCreating(true);
  };
  const rows = documents.filter(
    (item) =>
      item.type === tab &&
      (!focus || (!item.draft && inFocus(item, focus, today))) &&
      (client === 'all' || item.client === client) &&
      (status === 'all' || item.status === status) &&
      matches(query, item.number, item.client, item.idLine, item.subject),
  );
  const pages = usePages(rows, 'documents', 'Pagination des documents', [tab, client, status, query, focus?.label].join('|'));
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
        description="Factures, devis et contrats du cabinet"
        statsLabel="Facturation du cabinet"
        // Four figures at most (13/12/2026): the quotes and the contracts are counted on their tabs, below.
        stats={statistics.data && !statistics.error ? invoiceFigures(statistics.data, focus, (next) => showList({ tab: 'INVOICE', focus: next })) : []}
        actions={[
          { label: 'Modèles', href: '/parametres/modeles?onglet=facturation' },
          {
            label: 'Modèles Word',
            loading: writing,
            items: (['INVOICE', 'QUOTE', 'CREDIT_NOTE', 'CONTRACT'] as const).map((kind) => ({
              label: kind === 'CREDIT_NOTE' ? 'Avoir' : TYPES[kind].label,
              onPress: () => void takeWord(kind),
            })),
          },
          {
            label: creating ? 'Fermer la création' : 'Créer depuis un modèle',
            primary: !creating,
            kbd: 'N',
            expanded: creating,
            onPress: () => setCreating(!creating),
          },
        ]}
      />
      <PeriodBar
        period={period}
        back={back}
        label={billingPeriodDays(period, back, today).label}
        onChange={(next, shift) => {
          setPeriod({ period: next, back: shift });
          // The invoices of another period are no longer those of the figure.
          if (focus?.kind === 'issued' || focus?.kind === 'settled') setFocus(null);
        }}
      />
      {statistics.data && !statistics.error ? (
        <Suspense fallback={<LoadingCard />}>
          <BillingCharts data={statistics.data} onCreditor={(name) => showList({ tab: 'INVOICE', client: name })} />
        </Suspense>
      ) : statistics.error ? (
        <Carte padding="none">
          <EtatListe kind="error" title="Statistiques indisponibles" onAction={() => void statistics.refetch()} />
        </Carte>
      ) : (
        <LoadingCard />
      )}
      {!data && (
        <Carte padding="none">
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </Carte>
      )}
      <div ref={creator} className={css.target} hidden={!(data && creating)}>
        {data && creating && (
          <Creator
            hiddenModels={hiddenModels}
            templates={listed}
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
      </div>
      {settling && <Settlement key={settling.id} row={settling} onClose={() => setSettling(null)} />}
      {deciding && <Decision key={`${deciding.row.id}-${deciding.answer}`} row={deciding.row} answer={deciding.answer} onClose={() => setDeciding(null)} />}
      <div ref={list} className={css.target}>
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
      </div>
      {focus && (
        <div role="status" className={layout.inline}>
          <Badge label={focus.label} tone="marine" size="md" />
          <Bouton variant="secondary" size="sm" icon="x" label="Afficher toutes les factures" onPress={() => setFocus(null)} />
        </div>
      )}
      {tab === 'CREDIT_NOTE' ? (
        <CreditNotesList
          query={query}
          client={client}
          status={status}
          onResume={(draft) => open({ type: 'CREDIT_NOTE', draft })}
          onClear={() => setQuery('')}
        />
      ) : (
        <Carte
          title={TABS.find(([id]) => id === tab)?.[1]}
          description={rows.length > 1 ? `${rows.length} documents` : `${rows.length} document`}
          padding="none"
        >
          <Tableau
            caption="Documents"
            hideCaption
            narrowCards="wide"
            tight
            bordered={false}
            rows={pages.shown}
            rowId={(row) => row.id}
            state={state}
            columns={[
              { key: 'number', label: 'Numéro', value: (row) => ({ text: row.number, strong: true, identifier: !row.draft }) },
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
                render: (row) =>
                  row.draft ? (
                    <span className={css.actions}>
                      <Bouton
                        variant="secondary"
                        size="sm"
                        label="Reprendre"
                        ariaLabel={`Reprendre le brouillon ${draftOf(row.type)} pour ${row.client}`}
                        onPress={() => open({ type: row.type, resume: row.draft })}
                      />
                      <Bouton
                        variant="secondary"
                        size="sm"
                        label="Supprimer"
                        ariaLabel={`Supprimer le brouillon ${draftOf(row.type)} pour ${row.client}`}
                        onPress={() => removeDraft(row.draft!)}
                      />
                    </span>
                  ) : (
                    <span className={css.actions}>
                      <Bouton
                        variant="secondary"
                        size="sm"
                        label="PDF"
                        ariaLabel={`PDF ${row.number}`}
                        disabled={row.status === 'Brouillon'}
                        loading={pending === row.id}
                        onPress={() => void fetchPdf(row.id)}
                      />
                      <Bouton
                        variant="secondary"
                        size="sm"
                        label="Envoyer"
                        icon="send"
                        ariaLabel={`Envoyer ${row.number} au créancier`}
                        // A quote to a prospect has no contact: its PDF only (question 300).
                        disabled={row.status === 'Brouillon' || row.toProspect === true}
                        loading={sending.pending === row.id}
                        onPress={() => void sending.send(row.id, row.type)}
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
                      {row.decidable &&
                        (row.type === 'CONTRACT'
                          ? (['SIGNED'] as const)
                          : row.status === 'Expiré'
                            ? (['REFUSED'] as const)
                            : (['ACCEPTED', 'REFUSED'] as const)
                        ).map((answer) => (
                          <Bouton
                            key={answer}
                            variant="secondary"
                            size="sm"
                            label={ANSWERS[answer].label}
                            ariaLabel={`${ANSWERS[answer].label} ${row.number}`}
                            expanded={deciding?.row.id === row.id && deciding.answer === answer}
                            onPress={() => setDeciding({ row, answer })}
                          />
                        ))}
                      {row.settleable && (
                        <Bouton
                          variant="secondary"
                          size="sm"
                          label="Marquer réglée"
                          ariaLabel={`Marquer réglée ${row.number}`}
                          expanded={settling?.id === row.id}
                          onPress={() => setSettling(row)}
                        />
                      )}
                    </span>
                  ),
              },
            ]}
          />
          {pages.bar}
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
  templates,
  onClose,
  onIssued,
}: {
  data: BillingData;
  seed: Seed;
  hiddenModels: Set<string>;
  templates: z.infer<typeof templatesData>['items'] | undefined;
  onClose: () => void;
  onIssued: () => void;
}) {
  // A type whose only template is hidden is not offered, but for a draft or a copy of it (24/12/2026).
  const choices = CHOICES.filter(
    ({ value }) =>
      value === 'CREDIT_NOTE' ||
      ((value === 'INVOICE' || value === 'QUOTE' || value === 'CONTRACT') &&
        ((value === seed.type && Boolean(seed.copy ?? seed.resume)) ||
          TYPES[value].templates.some((item) => !hiddenModels.has(`${value}:${item.id}`)) ||
          ownTemplates(templates, value).length > 0)),
  );
  const [wanted, setType] = useState<Kind>(seed.type);
  const type = choices.some(({ value }) => value === wanted) ? wanted : (choices.map(({ value }) => value).find(isKind) ?? 'CREDIT_NOTE');
  // The radio group of shadcn/ui (20/12/2026): one type, each with its icon, the arrows to move.
  const picker = <ChoixCartes label="1. Type de document" layout="grid" value={type} options={choices} onChange={(next) => isKind(next) && setType(next)} />;
  if (type === 'CREDIT_NOTE')
    return (
      <CreditNoteCreator
        typePicker={picker}
        invoiceNumber={seed.invoice}
        reason={seed.reason}
        commission={seed.commission}
        draft={seed.draft}
        templates={ownTemplates(templates, 'CREDIT_NOTE')}
        onClose={onClose}
        onIssued={onIssued}
      />
    );
  return (
    <DocumentCreator
      key={type}
      data={data}
      type={type}
      own={ownTemplates(templates, type)}
      copy={type === seed.type ? seed.copy : undefined}
      resume={type === seed.type ? seed.resume : undefined}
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
  resume,
  hiddenModels,
  own,
  picker,
  onClose,
}: {
  data: BillingData;
  type: BillingType;
  /** The templates the firm added for this type. */
  own: Template[];
  copy?: Copy;
  resume?: BillingDraft;
  hiddenModels: Set<string>;
  picker: React.ReactNode;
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
  const step = models.length > 1 ? 3 : 2;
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
  const idLine = client.siren ? `SIREN ${sirenText(client.siren)} · TVA ${vatNumber(client.siren)}` : 'SIREN à renseigner (9 chiffres)';
  const update = (index: number, patch: Partial<BillingLine>) => setLines(lines.map((line, position) => (position === index ? { ...line, ...patch } : line)));
  const save = async (draft: boolean) => {
    const saved = await change('/billing', {
      body: {
        type,
        templateId: template.id,
        clientId: toProspect ? null : clientId,
        ...(toProspect
          ? { prospect: { name: prospect.name.trim(), address: prospect.address.trim(), siren: prospectSiren || null, signer: prospect.signer.trim() } }
          : {}),
        lines: contract ? [] : parsed.map((line, index) => ({ ...line, label: lines[index]?.label ?? '' })),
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
          ? `Le numéro devient définitif et la facture ne peut plus être modifiée : toute correction passera par un avoir. Échéance au ${formatDate(dueOn)} ; vous l’envoyez ensuite depuis la liste, avec « Envoyer ».`
          : type === 'QUOTE'
            ? `Le numéro devient définitif et le devis ne peut plus être modifié. Valable 30 jours, jusqu’au ${formatDate(validUntil)} : le client le retourne daté et signé, et vous notez sa réponse depuis la liste (« Marquer accepté » ou « Marquer refusé »).`
            : 'Le numéro devient définitif et le contrat ne peut plus être modifié. Il est signé sur papier par les deux signataires ; vous notez ensuite la date de la seconde signature depuis la liste (« Marquer signé »).',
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
            ...(type === 'INVOICE' ? [{ k: 'Échéance', v: formatDate(dueOn) }] : []),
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
  return (
    <Carte
      title="Créer depuis un modèle"
      info="Choisissez le type et le client : l’aperçu se met à jour au fur et à mesure."
      actionLabel="Fermer"
      onAction={onClose}
    >
      <div className={css.creator}>
        <div className={layout.stack}>
          {picker}
          {models.length > 1 && (
            <ChoixCartes
              label="2. Modèle"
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
          {/* A list to search (20/12/2026): the firm may have many creditors. */}
          <ChampChoix
            label={`${step}. Client`}
            value={clientId}
            options={[
              ...data.clients.map((item) => ({ value: item.id, label: companyName(item.name, item.legal) })),
              ...(quote ? [{ value: PROSPECT, label: 'Nouveau prospect…' }] : []),
            ]}
            help={toProspect ? 'Prospect : ses coordonnées sont gardées avec le devis.' : idLine}
            onChange={setClientId}
          />
          {toProspect && (
            <fieldset className={css.fieldset}>
              <legend>Prospect</legend>
              <Champ label="Raison sociale" required maxLength={200} value={prospect.name} onChange={(name) => setProspect({ ...prospect, name })} />
              <Champ label="Adresse" maxLength={300} value={prospect.address} onChange={(address) => setProspect({ ...prospect, address })} />
              <Champ
                label="SIREN"
                mask="siren"
                help="9 chiffres, si vous le connaissez"
                error={prospectWrong}
                value={prospect.siren}
                onChange={(siren) => setProspect({ ...prospect, siren })}
              />
              <Champ
                label="Signataire"
                maxLength={200}
                help="Nom et fonction"
                value={prospect.signer}
                onChange={(signer) => setProspect({ ...prospect, signer })}
              />
            </fieldset>
          )}
          {contract ? (
            <fieldset className={css.fieldset}>
              <legend>{step + 1}. Conditions</legend>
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
              <legend>{step + 1}. Lignes</legend>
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
                  label="Ajouter une ligne"
                  onPress={() => setLines([...lines, { label: 'Nouvelle ligne', quantity: '1', unitPrice: '0' }])}
                />
              </div>
              {/* The totals of the document, as the preview prints them (20/12/2026). */}
              <dl className={css.sum} aria-label="Totaux">
                <div>
                  <dt>Total HT</dt>
                  <dd>{money(totals.net)}</dd>
                </div>
                <div>
                  <dt>TVA 20 %</dt>
                  <dd>{money(totals.gross - totals.net)}</dd>
                </div>
                <div className={css.sumTotal}>
                  <dt>Total TTC</dt>
                  <dd>{money(totals.gross)}</dd>
                </div>
                {type === 'INVOICE' && (
                  <div>
                    <dt>Échéance</dt>
                    <dd>{formatDate(dueOn)}</dd>
                  </div>
                )}
                {quote && (
                  <div>
                    <dt>Valable jusqu’au</dt>
                    <dd>{formatDate(validUntil)}</dd>
                  </div>
                )}
              </dl>
            </fieldset>
          )}
          {type === 'INVOICE' && <span className={layout.hint}>La commission de chaque mois n’est pas à saisir ici : le reversement émet sa facture.</span>}
          <div className={css.bar}>
            <Bouton
              variant="secondary"
              label="Enregistrer le brouillon"
              disabled={toProspect && (!prospect.name.trim() || Boolean(prospectWrong))}
              onPress={() =>
                void save(true).then(
                  () =>
                    toast({
                      message: `Brouillon ${draftOf(type)} enregistré pour ${companyName(client.name, client.legal)} : sans numéro, visible de vous seul.`,
                    }),
                  (problem: unknown) => toast({ message: refusalOf(problem, type) ?? 'L’enregistrement a échoué. Réessayez.', tone: 'danger' }),
                )
              }
            />
            <Bouton
              label={definition.issue}
              disabled={
                (!contract && (lines.length === 0 || totals.net <= 0)) ||
                (contract && (!clientId || !dates)) ||
                (toProspect && (!prospect.name.trim() || Boolean(prospectWrong)))
              }
              onPress={issue}
            />
          </div>
        </div>
        <div className={css.paper}>
          {isOwnTemplate(template.id) && (
            <span className={layout.hint}>
              Les textes de « {template.label} » s’ajoutent sur le PDF.{' '}
              <Bouton variant="link" size="sm" label="Voir le modèle" href={`/parametres/modeles/${template.id}`} />
            </span>
          )}
          <article aria-label="Aperçu du document" tabIndex={0} className={css.sheet}>
            <header className={css.docHead}>
              <span className={layout.text}>
                <strong className={css.firm}>{companyName(data.firm.name)}</strong>
                <span>Cabinet de recouvrement de créances</span>
                <span>
                  {data.firm.address} · <LienTelephone number={data.firm.phone} />
                </span>
                {data.firm.email && <span>{data.firm.email}</span>}
                <span>
                  SIREN <Identifiant value={sirenText(data.firm.siren)} /> · TVA <Identifiant value={data.firm.vat} />
                </span>
              </span>
              <span className={`${layout.text} ${css.right}`}>
                <strong className={css.kind}>{definition.label}</strong>
                {number && (
                  <span>
                    <Identifiant value={number} /> (provisoire)
                  </span>
                )}
                <span>Paris, le {formatLongDate(new Date())}</span>
              </span>
            </header>
            <div className={css.client}>
              <strong>{softCapitals(client.legal)}</strong>
              <span>{client.address}</span>
              <span>
                <TexteIdentifiants text={idLine} />
              </span>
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
                  <span>Date et signature</span>
                </span>
                <span className={layout.text}>
                  <strong>Pour Legarec</strong>
                  <span>{signerText(data.firm.signer)}</span>
                  <span>Date et signature</span>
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

/** « Marquer réglée » an invoice typed by hand (question 298): the day and the way, noted once, for what is still due. */
function Settlement({ row, onClose }: { row: Row; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const today = todayInParis();
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<'CHEQUE' | 'TRANSFER'>('TRANSFER');
  const left = row.left ?? 0;
  const wrong =
    paidOn > today ? 'Le règlement ne peut pas être daté après aujourd’hui.' : paidOn < row.date ? 'Le règlement ne peut pas précéder la facture.' : undefined;
  const settle = () =>
    confirm({
      title: `Marquer la facture ${row.number} réglée ?`,
      body: 'Le règlement est noté une seule fois et ne se modifie plus. Le statut de la facture passe à « Réglée ».',
      confirmLabel: 'Marquer réglée',
      details: [
        { k: 'Client', v: row.client },
        { k: 'Montant réglé', v: money(left) },
        { k: 'Réglée le', v: formatDate(paidOn) },
        { k: 'Mode', v: method === 'CHEQUE' ? 'Chèque' : 'Virement' },
      ],
      onConfirm: async () => {
        try {
          await change(`/billing/${row.id}/settlement`, { body: { paidOn, method, expectedLeft: left } });
        } catch (problem) {
          const refusal = refusalOf(problem);
          if (!refusal) throw problem;
          toast({ message: refusal, tone: 'danger' });
          return;
        }
        toast({ message: `Facture ${row.number} marquée réglée.` });
        onClose();
      },
    });
  return (
    <Carte
      title={`Marquer réglée : ${row.number}`}
      description={`${row.client} · reste dû ${money(left)} · chèque ou virement, noté à la main`}
      actionLabel="Fermer"
      onAction={onClose}
    >
      <div className={layout.form}>
        <Champ label="Réglée le" type="date" value={paidOn} error={wrong} onChange={setPaidOn} />
        <Champ
          label="Mode de règlement"
          type="select"
          value={method}
          options={[
            { value: 'TRANSFER', label: 'Virement' },
            { value: 'CHEQUE', label: 'Chèque' },
          ]}
          onChange={(value) => setMethod(value === 'CHEQUE' ? 'CHEQUE' : 'TRANSFER')}
        />
      </div>
      <div className={layout.end}>
        <Bouton label="Marquer réglée" disabled={!paidOn || Boolean(wrong)} onPress={settle} />
      </div>
    </Carte>
  );
}

/**
 * The answer of the client, noted by hand once (question 299; no electronic signature): a quote accepted within its
 * validity, or refused; a contract signed, the day of its second signature.
 */
function Decision({ row, answer, onClose }: { row: Row; answer: Answer; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const today = todayInParis();
  const [day, setDay] = useState(today);
  const named = row.type === 'CONTRACT' ? `le contrat ${row.number}` : `le devis ${row.number}`;
  const wrong =
    day > today
      ? 'La date ne peut pas être après aujourd’hui.'
      : day < row.date
        ? `La date ne peut pas précéder ${row.type === 'CONTRACT' ? 'le contrat' : 'le devis'}.`
        : answer === 'ACCEPTED' && row.validUntil && day > row.validUntil
          ? `Le devis n’était plus valable après le ${formatDate(row.validUntil)}.`
          : undefined;
  const decide = () =>
    confirm({
      title: `${ANSWERS[answer].label} ${named} ?`,
      body: `La réponse est notée une seule fois et ne se modifie plus. Le statut passe à « ${ANSWERS[answer].status} ».`,
      confirmLabel: ANSWERS[answer].label,
      details: [
        { k: 'Client', v: companyName(row.client) },
        { k: 'Objet', v: row.subject },
        ...(row.amount === null ? [] : [{ k: 'Montant TTC', v: money(row.amount) }]),
        { k: ANSWERS[answer].day, v: formatDate(day) },
      ],
      onConfirm: async () => {
        try {
          await change(`/billing/${row.id}/decision`, { body: { decision: answer, decidedOn: day } });
        } catch (problem) {
          const refusal = refusalOf(problem, row.type);
          if (!refusal) throw problem;
          toast({ message: refusal, tone: 'danger' });
          return;
        }
        toast({ message: `${row.type === 'CONTRACT' ? 'Contrat' : 'Devis'} ${row.number} marqué ${ANSWERS[answer].status.toLowerCase()}.` });
        onClose();
      },
    });
  return (
    <Carte
      title={`${ANSWERS[answer].label} : ${row.number}`}
      description={`${companyName(row.client)} · ${row.subject} · noté à la main, sans signature électronique`}
      actionLabel="Fermer"
      onAction={onClose}
    >
      <div className={layout.form}>
        <Champ label={ANSWERS[answer].day} type="date" value={day} error={wrong} onChange={setDay} />
      </div>
      <div className={layout.end}>
        <Bouton label={ANSWERS[answer].label} disabled={!day || Boolean(wrong)} onPress={decide} />
      </div>
    </Carte>
  );
}
