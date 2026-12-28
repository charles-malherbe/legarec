import {
  billingData,
  type BillingPeriod,
  billingPeriodDays,
  billingStatistics,
  BILLING_MODEL_OF,
  companyName,
  formatCents,
  formatDate,
  type BillingData,
  type BillingDraft,
  todayInParis,
  type BillingType,
  type CreditNoteDraft,
  creditNotesData,
  templateDetail,
  templatesData,
  LETTER_TEMPLATES,
} from '@legarec/contracts';
import {
  Badge,
  Bouton,
  Carte,
  Champ,
  EtatListe,
  PageHeader,
  Tableau,
  Toolbar,
  useConfirm,
  usePages,
  useToast,
  ChoixCartes,
  type ChoixCarte,
  lazyPart,
  ChiffresCles,
  useStatistiques,
} from '@legarec/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { z } from 'zod';
import { api } from '../../app/api';
import { ready } from '../../app/features';
import { saveFile } from '@legarec/platform';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import { listState, matches } from '../../shared/listState';
import css from './Billing.module.css';
import { draftOf, money, refusalOf } from './billingShared';
import { DocumentSheet, type Copy } from './DocumentSheet';
import { modelLabel, ownTemplates, TYPES } from './templates';
import { type Focus, inFocus, invoiceFigures } from './billingFigures';
import { PeriodBar } from './PeriodBar';
import { useBillingPdf, useSendDocument } from './billingPdf';
import { CreditNoteCreator, creditNotePrefill, creditNoteRows, CreditNotesList } from './CreditNotes';

const TABS: [BillingType, string][] = [
  ['INVOICE', 'Factures'],
  ['QUOTE', 'Devis'],
  ['CONTRACT', 'Contrats'],
];
/** Their library of charts is heavy: read once the statistics are asked for. */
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
/**
 * « Attestation de solde », offered with the documents of Facturation (28/12/2026): a letter to the debtor of a case paid
 * in full, written and sent where the other letters are. Its card leads there, with its name and its line of that page.
 */
const CLEARANCE = 'CLEARANCE';
const CLEARANCE_CHOICE: ChoixCarte = { value: CLEARANCE, label: LETTER_TEMPLATES.CLEARANCE.label, hint: LETTER_TEMPLATES.CLEARANCE.hint, icon: 'check-circle' };
const CLEARANCE_PATH = `/documents/rediger?modele=${LETTER_TEMPLATES.CLEARANCE.slug}`;

/** The answer the row offers to note (question 299). */
type Answer = 'ACCEPTED' | 'REFUSED' | 'SIGNED';
const ANSWERS: Record<Answer, { label: string; day: string; status: string }> = {
  ACCEPTED: { label: 'Marquer accepté', day: 'Accepté le', status: 'Accepté' },
  REFUSED: { label: 'Marquer refusé', day: 'Refusé le', status: 'Refusé' },
  SIGNED: { label: 'Marquer signé', day: 'Date de la seconde signature', status: 'Signé' },
};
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
  const figures = useStatistiques();
  const statistics = useQuery({
    queryKey: [statisticsPath],
    queryFn: () => api(billingStatistics, statisticsPath),
    placeholderData: keepPreviousData,
    enabled: figures.shown,
  });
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
  // Opened on a document of the list, or with the key N: the sheet comes into view, and the keyboard with it.
  const opened = seed.key > 0 || prefill !== null;
  const loaded = data !== undefined;
  useEffect(() => {
    if (!opened || !loaded) return;
    creator.current?.scrollIntoView({ block: 'start' });
    creator.current?.focus({ preventScroll: true });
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
    emptyText: 'Remplissez la feuille, puis émettez le document.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });
  return (
    <>
      <PageHeader
        title="Facturation"
        description="Factures, devis, contrats et avoirs du cabinet"
        actions={[
          figures.action,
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
            label: creating ? 'Fermer la feuille' : 'Nouveau document',
            primary: !creating,
            kbd: 'N',
            expanded: creating,
            onPress: () => (creating ? setCreating(false) : open({ type: tab })),
          },
        ]}
      />
      {figures.shown && (
        <>
          {statistics.data && !statistics.error && (
            // Four figures at most (13/12/2026): the quotes and the contracts are counted on their tabs, below.
            <ChiffresCles label="Facturation du cabinet" stats={invoiceFigures(statistics.data, focus, (next) => showList({ tab: 'INVOICE', focus: next }))} />
          )}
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
        </>
      )}
      {!data && (
        <Carte padding="none">
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </Carte>
      )}
      <div ref={creator} tabIndex={-1} className={`${css.target} ${css.creator}`} hidden={!(data && creating)}>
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
                          toast({ message: `Copie de ${row.number} ouverte sur la feuille.` });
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

/** The type, then its sheet; an « Avoir » corrects an invoice already issued. */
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
  const [wanted, setType] = useState<Kind | typeof CLEARANCE>(seed.type);
  // Offered as long as the letters are open and its template is neither hidden nor removed, as « Rédiger un courrier » offers it.
  const clearance = ready('letters') && (!templates || templates.some((item) => item.id === LETTER_TEMPLATES.CLEARANCE.slug && !item.hidden));
  const type =
    wanted === CLEARANCE
      ? clearance
        ? CLEARANCE
        : (choices.map(({ value }) => value).find(isKind) ?? 'CREDIT_NOTE')
      : choices.some(({ value }) => value === wanted)
        ? wanted
        : (choices.map(({ value }) => value).find(isKind) ?? 'CREDIT_NOTE');
  return (
    <>
      {/* Outside the sheet, drawn anew for each type: the arrows of the keyboard go on from one type to the next. */}
      <ChoixCartes
        label="Type de document"
        layout="grid"
        value={type}
        options={clearance ? [...choices, CLEARANCE_CHOICE] : choices}
        onChange={(next) => (isKind(next) || next === CLEARANCE) && setType(next)}
      />
      {type === CLEARANCE ? (
        <Carte
          region
          title={LETTER_TEMPLATES.CLEARANCE.label}
          description="Un courrier pour le débiteur d’un dossier soldé. Il se rédige et s’envoie avec les autres courriers."
          actionLabel="Rédiger l’attestation"
          actionHref={CLEARANCE_PATH}
        />
      ) : type === 'CREDIT_NOTE' ? (
        <CreditNoteCreator
          invoiceNumber={seed.invoice}
          reason={seed.reason}
          commission={seed.commission}
          draft={seed.draft}
          templates={ownTemplates(templates, 'CREDIT_NOTE')}
          onIssued={onIssued}
        />
      ) : (
        <DocumentSheet
          key={type}
          data={data}
          type={type}
          own={ownTemplates(templates, type)}
          copy={type === seed.type ? seed.copy : undefined}
          resume={type === seed.type ? seed.resume : undefined}
          hiddenModels={hiddenModels}
          onClose={onClose}
        />
      )}
    </>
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
