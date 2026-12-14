import {
  companyName,
  EMAIL_CATEGORIES,
  emailCategory,
  emailText,
  formatCents,
  fullName,
  mailboxData,
  shellData,
  type EmailDraft,
  type EmailThread,
  type MessageTemplate,
} from '@legarec/contracts';
import {
  Alerte,
  Avatar,
  Badge,
  Bouton,
  Case,
  Champ,
  ChampChoix,
  EditeurTexte,
  EtatListe,
  Icone,
  PageHeader,
  Pagination,
  SuggestionIA,
  TexteIdentifiants,
  Toolbar,
  useConfirm,
  useToast,
  type Tone,
} from '@legarec/ui';
import { useQuery } from '@tanstack/react-query';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { api, ApiError } from '../../app/api';
import { isContactCap, PlafondAtteint } from '../../app/contactCap';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi, useChange } from '../../app/data';
import { soonAt } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
import { counted } from '../../shared/groupAction';
import { pageOf } from '../../shared/paging';
import { listState, matches } from '../../shared/listState';
import css from './Emails.module.css';
import type { DocumentToSend } from '../billing/billingPdf';
import { ForwardMessage } from './ForwardMessage';
import { refusalText } from './refusals';
import { StaffMessageForm } from './StaffMessageForm';

const TONE: Record<EmailThread['category'], Tone> = {
  PAYMENT_PLAN: 'warning',
  DISPUTE: 'violet',
  PAYMENT: 'success',
  PROMISE: 'warning',
  BOUNCE: 'danger',
  OTHER: 'neutral',
};
const TODO: EmailThread['category'][] = ['PAYMENT_PLAN', 'DISPUTE', 'BOUNCE'];
type Filter = 'all' | 'unread' | 'todo' | 'portal';
const FILTERS: [Filter, string, (item: EmailThread) => boolean][] = [
  ['all', 'Tous', () => true],
  ['unread', 'Non lus', (item) => item.unread],
  ['todo', 'À traiter', (item) => TODO.includes(item.category)],
  ['portal', 'Espace débiteur', (item) => item.source === 'DEBTOR_PORTAL'],
];
const LABELS = ['PAYMENT', 'PAYMENT_PLAN', 'DISPUTE', 'BOUNCE'] as const;
const FOLDERS = [
  ['inbox', 'Boîte de réception'],
  ['sent', 'Envoyés'],
  ['drafts', 'Brouillons'],
  ['auto', 'Relances auto.'],
  ['archive', 'Archivés'],
] as const;

/** After this long without a draft, the screen stops reading again: the worker may be stopped. */
const DRAFT_WAIT_MS = 90_000;
/** Beyond this, the last reading of the mailbox is said late. */
const SYNC_LATE_MINUTES = 15;
/** The answers sent from the mailbox this hour, below which the screen warns, as the new message. */
const QUOTA_WARNING = 20;
/** The longest answer the space of the debtor takes (`portalMessageBody`). */
const PORTAL_TEXT = 5000;
/** The draft is there, or the assistant will not write one (refused by a guard, budget spent): nothing more to wait for. */
const settled = (item: EmailThread | undefined) => !item?.ai || item.ai.draft !== null || item.ai.draftable === false;

/** An address that breaks after its @ and before its dots, never in the middle of a word (long addresses, narrow screens). */
function Address({ value }: { value: string }) {
  return (
    <>
      {value.split(/(?<=@)|(?=\.)/u).map((part, index) => (
        <Fragment key={index}>
          {index > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </>
  );
}

export function EmailsPage() {
  const scope = useCreditorScope();
  /** The message whose draft was asked to the assistant: the mailbox is read again until it comes. */
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const { data, isPending, error, refetch } = useApi(mailboxData, '/emails', {
    refetchInterval: (query) => (awaiting && !settled(query.state.data?.threads.find((item) => item.id === awaiting)) ? 4_000 : false),
  });
  useEffect(() => {
    if (!awaiting) return;
    const timer = window.setTimeout(() => setAwaiting((current) => (current === awaiting ? null : current)), DRAFT_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [awaiting]);
  const change = useChange();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [folder, setFolder] = useState<(typeof FOLDERS)[number][0]>('inbox');
  const [label, setLabel] = useState('all');
  const location = useLocation() as { pathname: string; state: { to?: string; document?: DocumentToSend; conversation?: string } | null };
  const navigate = useNavigate();
  const from = location.state;
  /** A conversation opened from the exchanges of a case (10/12/2026). */
  const [selected, setSelected] = useState<string | null>(from?.conversation ?? null);
  const [opening, setOpening] = useState(from?.conversation ?? null);
  // Shown in its folder once the mailbox is read: an archived one is not in the inbox.
  if (opening && data) {
    setOpening(null);
    if (data.threads.find((item) => item.id === opening)?.archived) setFolder('archive');
  }
  const [compose, setCompose] = useState(!!from?.to || !!from?.document);
  const [initialTo, setInitialTo] = useState(from?.to ?? '');
  /** An invoice or a credit note to send to its creditor, from Facturation (V3). */
  const [toSend, setToSend] = useState<DocumentToSend | undefined>(from?.document);
  // The address only serves once: it must not survive in the browser history.
  useEffect(() => {
    if (from?.to || from?.document || from?.conversation) void navigate(location.pathname, { replace: true, state: null });
  }, [from?.to, from?.document, from?.conversation, location.pathname, navigate]);
  const [draft, setDraft] = useState<EmailDraft | undefined>();
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  // Any filter changed, the creditor of the menu included, starts again from the first page.
  const filters = [folder, filter, label, scope.id, query, size].join('\n');
  const [applied, setApplied] = useState(filters);
  if (applied !== filters) {
    setApplied(filters);
    setPage(1);
  }
  // The creditors of the menu, already read by the shell: the name of the one active.
  const { data: shell } = useQuery({ queryKey: ['shell'], queryFn: () => api(shellData, '/shell'), enabled: false });
  const threads = data?.threads ?? [];
  const inbox = threads.filter((item) => !item.archived);
  const test = FILTERS.find(([id]) => id === filter)?.[2] ?? (() => true);
  const base =
    folder === 'archive'
      ? threads.filter((item) => item.archived)
      : folder === 'inbox'
        ? inbox
        : folder === 'sent'
          ? threads.filter((item) => item.replies.length > 0)
          : [];
  const rows = base.filter(
    (item) =>
      test(item) &&
      (label === 'all' || item.category === label) &&
      (scope.id === 'all' || item.creditorId === scope.id) &&
      matches(query, item.from, item.email, item.subject, item.body, item.debtor, item.reference, item.siren, item.creditor),
  );
  const paged = pageOf(rows, page, size);
  // The message chosen, or the first of the page shown.
  const current = rows.find((item) => item.id === selected) ?? paged.shown[0];
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Boîte vide',
    emptyText: 'Aucun e-mail dans ce dossier pour le moment.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });
  const s = data?.stats;
  // The tabs count what the creditor of the menu leaves in the inbox, as the list.
  const scoped = inbox.filter((item) => scope.id === 'all' || item.creditorId === scope.id);
  const synced = data?.syncedMinutesAgo;
  const counts = { inbox: data?.folders.inbox, drafts: data?.folders.drafts, auto: data?.folders.automatic, sent: undefined, archive: undefined };
  const folderName = FOLDERS.find(([id]) => id === folder)?.[1] ?? '';
  return (
    <>
      <PageHeader
        title="E-mails"
        loading={isPending}
        description="Boîte recouvrement@legarec.fr en réception seule · réponses depuis votre adresse professionnelle (OVH) · envois automatiques par Resend"
        status={
          data &&
          (synced === null || synced === undefined
            ? { label: 'Jamais synchronisée', tone: 'warning' }
            : { label: `Synchronisée il y a ${synced} min`, tone: synced > SYNC_LATE_MINUTES ? 'warning' : 'success' })
        }
        statsLabel="Indicateurs e-mails"
        // The mailbox could not be read: no figure rather than empty ones; the list says why and offers to try again.
        stats={
          error && !data
            ? undefined
            : [
                { label: 'Non lus', value: String(s?.unread ?? ''), sub: 'dans la boîte partagée' },
                { label: 'À traiter', value: String(s?.todo ?? ''), sub: 'échéancier, litige, rebond', tone: 'warning' },
                { label: 'Délai de réponse moyen', value: s?.delay ?? '', sub: 'sur 7 jours' },
                { label: 'Envoyés automatiquement', value: String(s?.automatic ?? ''), sub: 'cette semaine, via Resend' },
              ]
        }
        actions={[
          { label: 'Modèles', href: '/parametres/modeles' },
          {
            label: '+ Rédiger',
            primary: true,
            kbd: 'N',
            expanded: compose,
            onPress: () => {
              setDraft(undefined);
              setInitialTo('');
              setCompose(!compose);
            },
          },
        ]}
      />
      <Toolbar
        label="Filtrer les e-mails"
        placeholder="Débiteur, SIRET, objet…"
        query={query}
        onQuery={setQuery}
        // Counted once the mailbox is read: never « 0 » while it loads or failed.
        tabs={FILTERS.map(([id, text, check]) => ({
          label: text,
          count: data ? scoped.filter(check).length : undefined,
          selected: id === filter,
          pick: () => setFilter(id),
        }))}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : companyName(shell?.creditors.find((item) => item.id === scope.id)?.name ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
        filters={[
          {
            label: 'Étiquette',
            value: label,
            options: [
              { value: 'all', label: 'Toutes les étiquettes' },
              ...emailCategory.options.map((value) => ({ value, label: EMAIL_CATEGORIES[value].tag })),
            ],
            onChange: setLabel,
          },
        ]}
      />
      {compose && data && (
        <StaffMessageForm
          key={draft?.id ?? 'new'}
          sender={data.sender}
          templates={data.templates.filter((item) => item.use !== 'REPLY')}
          draft={draft}
          initialTo={initialTo}
          attachment={toSend}
          recipient={
            draft?.caseId && draft.recipient
              ? { email: draft.to, name: draft.recipient.name, reference: draft.recipient.reference, caseId: draft.caseId, isDebtor: true }
              : undefined
          }
          onClose={() => {
            setCompose(false);
            setDraft(undefined);
            setInitialTo('');
            setToSend(undefined);
          }}
        />
      )}
      <div className={css.grid} data-wide={folder === 'drafts' || folder === 'auto' || undefined}>
        <nav aria-label="Dossiers de messagerie" className={css.folders}>
          {FOLDERS.map(([id, text]) => (
            <button key={id} type="button" className={css.folder} aria-current={id === folder} onClick={() => setFolder(id)}>
              {text}
              {counts[id] !== undefined && counts[id] !== 0 && <span className={css.count}>{counts[id]}</span>}
            </button>
          ))}
          {(folder === 'inbox' || folder === 'sent' || folder === 'archive') && <span className={css.labels}>Étiquettes</span>}
          {(folder === 'inbox' || folder === 'sent' || folder === 'archive') &&
            LABELS.map((value) => (
              <button key={value} type="button" className={css.label} aria-pressed={label === value} onClick={() => setLabel(label === value ? 'all' : value)}>
                <span aria-hidden className={css.dot} data-tone={TONE[value]} />
                {EMAIL_CATEGORIES[value].tag}
              </button>
            ))}
        </nav>
        {(folder === 'drafts' || folder === 'auto') && !data && (
          <div>
            <ListHead title={folderName} />
            <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
          </div>
        )}
        {folder === 'drafts' && data && (
          <Drafts
            drafts={data.drafts.filter((item) => matches(query, item.to, item.subject, item.text, item.recipient?.name ?? ''))}
            searching={!!query.trim()}
            onClear={() => setQuery('')}
            onOpen={(item) => {
              setDraft(item);
              setCompose(true);
            }}
          />
        )}
        {folder === 'auto' && data && (
          <Automatic
            items={data.automatic.filter(
              (item) => (scope.id === 'all' || item.creditorId === scope.id) && matches(query, item.debtor, item.creditor, item.subject),
            )}
            searching={!!query.trim()}
            onClear={() => setQuery('')}
          />
        )}
        {folder !== 'drafts' && folder !== 'auto' && (
          <>
            <section aria-label="Liste des e-mails" className={layout.card}>
              <ListHead title={folderName}>
                {/* Counted once the mailbox is read: never « 0 message » while it loads or failed. */}
                {data && counted(rows.length, 'message')}
                {/* The API lists the most recent conversations only: said when there are more. */}
                {data && data.total > threads.length && ` · ${threads.length.toLocaleString('fr-FR')} plus récents sur ${data.total.toLocaleString('fr-FR')}`}
              </ListHead>
              {state ? (
                <EtatListe {...state} />
              ) : (
                <ul className={`${layout.scroll} ${css.messages}`} tabIndex={0} aria-label="Messages">
                  {paged.shown.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={layout.rowButton}
                        aria-current={item.id === current?.id}
                        onClick={() => {
                          setSelected(item.id);
                          if (item.unread && item.canAct !== false) void change(`/emails/${item.id}/read`).catch(() => undefined);
                        }}
                      >
                        <span aria-hidden className={css.unreadDot} data-unread={item.unread || undefined} />
                        <span className={css.item}>
                          {/* The name wraps beside the time, which keeps its place on the right. */}
                          <span className={css.itemHead}>
                            <strong className={css.from} data-unread={item.unread || undefined}>
                              {item.from}
                              {item.unread && <span className={layout.hidden}> (non lu)</span>}
                            </strong>
                            <span className={`${layout.hint} ${css.time}`}>{item.time}</span>
                          </span>
                          {/* Whole: a subject often carries an amount or a reference, never cut. Only the excerpt is. */}
                          <span className={css.itemSubject} data-unread={item.unread || undefined}>
                            {item.subject}
                          </span>
                          <span className={`${layout.muted} ${layout.ellipsis}`} data-excerpt>
                            <TexteIdentifiants text={item.body.replace(/\s+/g, ' ')} />
                          </span>
                          <span className={css.tags}>
                            <Badge
                              label={EMAIL_CATEGORIES[item.category].tag}
                              tone={TONE[item.category]}
                              icon={item.ai?.categoryProposed ? 'sparkle' : undefined}
                              title={item.ai?.categoryProposed ? 'Catégorie proposée par l’IA' : undefined}
                            />
                            {item.creditor && <Badge label={companyName(item.creditor)} />}
                            {item.source === 'DEBTOR_PORTAL' && <Badge label="Espace débiteur" tone="teal" />}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!state && data && (
                <Pagination
                  total={paged.total}
                  page={paged.current}
                  size={size}
                  unit="e-mails"
                  label="Pagination des e-mails"
                  onPage={setPage}
                  onSize={setSize}
                />
              )}
            </section>
            {current && data ? (
              <Reader
                key={current.id}
                mail={current}
                sender={data.sender}
                templates={data.templates.filter((item) => item.use !== 'NEW')}
                drafting={awaiting === current.id && !settled(current)}
                onDraftAsked={() => setAwaiting(current.id)}
              />
            ) : (
              // Nothing to read (loading, error, empty folder, no result): the list says it; the pane stays blank.
              <div aria-hidden className={css.blankReader} />
            )}
          </>
        )}
      </div>
    </>
  );
}

/** What became of an automatic e-mail: delivered only once Resend says so (neither opening nor clicks are followed). */
const AUTO_STATUS = {
  PENDING: ['En attente', 'neutral'],
  SENT: ['Envoyé', 'info'],
  DELIVERED: ['Distribué', 'success'],
  UNCERTAIN: ['Incertain', 'warning'],
  FAILED: ['Rejeté', 'danger'],
} as const;

interface ListSearch {
  searching: boolean;
  onClear: () => void;
}

/** The folder shown and what it holds, above its list. */
function ListHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={css.listHead}>
      <h2 className={css.listTitle}>{title}</h2>
      <span className={layout.hint}>{children}</span>
    </div>
  );
}

function Drafts({ drafts, searching, onClear, onOpen }: ListSearch & { drafts: EmailDraft[]; onOpen: (item: EmailDraft) => void }) {
  const change = useChange();
  const toast = useToast();
  const remove = async (item: EmailDraft) => {
    try {
      await change(`/emails/drafts/${item.id}`, { method: 'DELETE' });
    } catch {
      toast({ message: 'Le brouillon n’a pas été supprimé. Réessayez.' });
      return;
    }
    toast({
      message: 'Brouillon supprimé.',
      undo: () => void change('/emails/drafts', { body: { ...item, creditorId: item.creditor?.id ?? null }, schema: z.object({ id: z.string() }) }),
    });
  };
  return (
    <section aria-label="Brouillons">
      <ListHead title="Brouillons">{drafts.length > 0 && counted(drafts.length, 'brouillon')}</ListHead>
      {drafts.length === 0 ? (
        searching ? (
          <EtatListe kind="noresult" onAction={onClear} />
        ) : (
          <EtatListe kind="empty" title="Aucun brouillon" text="Les messages enregistrés sans être envoyés apparaissent ici." />
        )
      ) : (
        <ul className={`${layout.list} ${css.rows}`}>
          {drafts.map((item) => (
            <li key={item.id}>
              <span className={`${layout.text} ${layout.grow}`}>
                <span className={`${layout.strong} ${css.wraps}`}>{item.subject || '(sans objet)'}</span>
                <span className={layout.hint}>
                  {item.to ? <Address value={item.to} /> : 'Sans destinataire'} · {item.updated}
                </span>
              </span>
              <span className={css.rowActions}>
                <Bouton
                  variant="secondary"
                  size="sm"
                  label="Reprendre"
                  ariaLabel={`Reprendre : ${item.subject || 'sans objet'}`}
                  onPress={() => onOpen(item)}
                />
                <Bouton
                  variant="ghost"
                  size="sm"
                  label="Supprimer"
                  ariaLabel={`Supprimer : ${item.subject || 'sans objet'}`}
                  onPress={() => void remove(item)}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Automatic({ items, searching, onClear }: ListSearch & { items: z.infer<typeof mailboxData>['automatic'] }) {
  return (
    <section aria-label="Relances automatiques">
      <ListHead title="Relances auto.">{items.length > 0 && counted(items.length, 'e-mail')}</ListHead>
      {items.length === 0 ? (
        searching ? (
          <EtatListe kind="noresult" onAction={onClear} />
        ) : (
          <EtatListe kind="empty" title="Aucune relance automatique" text="Les envois des scénarios apparaissent ici." />
        )
      ) : (
        <ul className={`${layout.list} ${css.rows}`}>
          {items.map((item) => (
            <li key={item.id}>
              <span className={`${layout.text} ${layout.grow}`}>
                <Link to={`/debiteurs/${item.caseId}`} className={`${layout.strong} ${css.wraps}`}>
                  {companyName(item.debtor)}
                </Link>
                <span className={layout.hint}>
                  {item.subject} · {companyName(item.creditor)} · {item.when}
                </span>
              </span>
              <Badge label={AUTO_STATUS[item.status][0]} tone={AUTO_STATUS[item.status][1]} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Reader({
  mail,
  sender,
  templates,
  drafting,
  onDraftAsked,
}: {
  mail: EmailThread;
  sender: z.infer<typeof mailboxData>['sender'];
  templates: MessageTemplate[];
  /** The draft of the assistant is asked and not written yet. */
  drafting: boolean;
  onDraftAsked: () => void;
}) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [reply, setReply] = useState('');
  const [drafted, setDrafted] = useState(false);
  const [template, setTemplate] = useState('');
  const [statement, setStatement] = useState(false);
  /** The answer the cap of contacts stopped (question 241): a message received more than 7 days ago. Nothing has left. */
  const [capped, setCapped] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState(false);
  /** Why the API refused the answer, said under it; nothing has left. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const portal = mail.source === 'DEBTOR_PORTAL';
  /** Answered in the space of the debtor; a message written without the access code is answered by e-mail. */
  const inSpace = portal && mail.verified;
  /** Without the access code and without an address: nothing can be answered from here. */
  const unreachable = portal && !mail.verified && !mail.email;
  const canAct = mail.canAct !== false;
  const quotaLeft = sender.hourlyQuota - sender.sentThisHour;
  /** The account statement goes with an e-mail of a case only (question 240): never in the space, nor without a case. */
  const statementOffered = !portal && !!mail.caseId;
  const archive = async (archived: boolean) => {
    try {
      await change(`/emails/${mail.id}/archive`, { method: 'PUT', body: { archived } });
    } catch (error) {
      toast({
        tone: 'danger',
        message: refusalText(error) ?? (archived ? 'Le message n’a pas été archivé. Réessayez.' : 'Le message n’a pas été remis dans la boîte. Réessayez.'),
      });
      return;
    }
    toast({
      message: archived ? 'Message archivé.' : 'Message remis dans la boîte.',
      undo: () => void change(`/emails/${mail.id}/archive`, { method: 'PUT', body: { archived: !archived } }),
    });
  };
  const send = (text: string) =>
    confirm({
      title: inSpace ? 'Répondre dans l’espace débiteur ?' : `Envoyer cette réponse à ${mail.from} ?`,
      body: inSpace
        ? 'La réponse apparaît dans l’espace débiteur ; un e-mail l’avertit sans reprendre le contenu.'
        : mail.caseId
          ? 'Le message part de votre boîte OVH avec votre signature ; une copie est ajoutée à l’historique du dossier.'
          : 'Le message part de votre boîte OVH avec votre signature.',
      confirmLabel: 'Envoyer',
      details: [
        { k: 'Destinataire', v: inSpace ? `${companyName(mail.debtor)} (espace débiteur)` : emailText(mail.email) },
        ...(inSpace ? [] : [{ k: 'Expéditeur', v: `${fullName(sender.name)} <${emailText(sender.address)}>` }]),
        ...(mail.caseId ? [{ k: 'Dossier', v: `${companyName(mail.debtor)} · ${mail.reference}` }] : []),
        ...(statementOffered && statement ? [{ k: 'Pièce jointe', v: 'Relevé de compte' }] : []),
      ],
      onConfirm: () => post(text),
    });
  /** Sent, or refused with its reason said under the answer (the confirmation closes); an unknown failure keeps it open. */
  const post = async (text: string, capOverride?: string) => {
    setRefusal(null);
    try {
      // Said with the answer: whether it starts from the draft of the assistant (its journal, docs/ia.md).
      await change(`/emails/${mail.id}/replies`, {
        body: { text, statement: statementOffered && statement, ...(capOverride ? { capOverride } : {}), ...(drafted ? { aiDraft: true } : {}) },
      });
    } catch (error) {
      if (isContactCap(error)) {
        setCapped(text);
        return;
      }
      const reason = refusalText(error);
      if (reason === null) throw error;
      setCapped(null);
      setRefusal(reason);
      return;
    }
    setCapped(null);
    setReply('');
    setTemplate('');
    setStatement(false);
    setDrafted(false);
    toast({ message: capOverride ? 'Réponse envoyée, en dérogation au plafond de contacts.' : 'Réponse envoyée.' });
  };
  /** « Brouillon IA » without a draft yet: asked to the assistant, written by the worker, shown here a moment later. */
  const askDraft = async () => {
    try {
      await change(`/emails/${mail.id}/ai-draft`);
      onDraftAsked();
      toast({ message: 'Brouillon IA demandé : il s’affiche ici dans quelques instants.' });
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : null;
      toast({
        tone: 'danger',
        message:
          code === 'AI_OFF'
            ? 'Les brouillons de l’IA sont désactivés.'
            : error instanceof ApiError && error.status === 429
              ? 'Trop de demandes en une heure : réessayez plus tard.'
              : 'La demande n’a pas abouti. Réessayez dans un instant.',
      });
    }
  };
  const recategorize = async (category: string) => {
    const before = mail.category;
    try {
      await change(`/emails/${mail.id}/category`, { method: 'PUT', body: { category } });
    } catch (error) {
      toast({ tone: 'danger', message: refusalText(error) ?? 'La catégorie n’a pas été corrigée. Réessayez.' });
      return;
    }
    toast({ message: 'Catégorie corrigée.', undo: () => void change(`/emails/${mail.id}/category`, { method: 'PUT', body: { category: before } }) });
  };
  return (
    <article aria-labelledby="mail-sujet" className={layout.card}>
      <div className={`${layout.between} ${css.readerBar}`}>
        <span className={layout.inline}>
          {/* To a colleague only, an e-mail received: the space of the debtor keeps its messages with the case. */}
          {canAct && !portal && <Bouton variant="secondary" size="sm" label="Transférer" disabled={forwarding} onPress={() => setForwarding(true)} />}
          {/* The space of the debtor keeps its messages with the case: nothing to archive there. */}
          {canAct && !portal && (
            <Bouton variant="secondary" size="sm" label={mail.archived ? 'Désarchiver' : 'Archiver'} onPress={() => void archive(!mail.archived)} />
          )}
        </span>
        <Bouton
          variant="secondary"
          size="sm"
          label="Appeler l'expéditeur"
          icon="phone"
          href="/appels"
          disabled={mail.category === 'BOUNCE'}
          soon={mail.category === 'BOUNCE' ? undefined : soonAt('/appels')}
        />
      </div>
      <div className={`${layout.stack} ${css.readerBody}`}>
        {forwarding && (
          <ForwardMessage key={mail.id} mail={mail} from={`${fullName(sender.name)} <${emailText(sender.address)}>`} onClose={() => setForwarding(false)} />
        )}
        <div className={css.heading}>
          <h2 id="mail-sujet" className={css.subject}>
            {mail.subject}
          </h2>
          <div className={css.sender}>
            {/* The name follows in text: the initials are only a mark. */}
            <span aria-hidden>
              <Avatar title={mail.from} size={40} />
            </span>
            <span className={layout.text}>
              <span className={css.senderName}>
                <strong>{mail.from}</strong>{' '}
                <span className={layout.muted}>
                  {mail.email && (
                    // On its own line rather than begun at the end of the name's, when the line is too short for both.
                    <span className={layout.piece}>
                      &lt;
                      <Address value={emailText(mail.email)} />
                      &gt;
                    </span>
                  )}
                  {portal && (mail.email ? ' · via l’espace débiteur' : 'via l’espace débiteur')}
                </span>
              </span>
              <span className={layout.hint}>
                {portal ? (
                  'Espace débiteur'
                ) : (
                  <>
                    À : <Address value="recouvrement@legarec.fr" />
                  </>
                )}{' '}
                · <span className={layout.piece}>{mail.date}</span>
              </span>
            </span>
          </div>
        </div>
        {portal && !mail.verified && (
          <Alerte tone="warning" compact text="Message envoyé sans code d’accès : « non vérifié ». Confirmez l’identité avant de répondre sur le dossier." />
        )}
        {mail.caseId ? (
          <div className={css.caseCard}>
            <span className={`${layout.text} ${css.caseMain}`}>
              <span className={layout.hint}>Dossier lié</span>
              <Link to={`/debiteurs/${mail.caseId}`} className={layout.strong}>
                {/* The reference stays whole on its line, underlined with the link when links are. */}
                {companyName(mail.debtor)} · <span className={css.caseRef}>{mail.reference}</span>
              </Link>
              <span className={layout.hint}>Créancier : {companyName(mail.creditor)}</span>
            </span>
            <span className={layout.text}>
              <span className={layout.hint}>Montant dû</span>
              <strong className={layout.num}>{formatCents(mail.due)}</strong>
            </span>
            <Badge label={EMAIL_CATEGORIES[mail.category].tag} tone={TONE[mail.category]} />
          </div>
        ) : mail.creditorId ? (
          // No case, but a creditor's contact picked in « Destinataire » (07/12/2026).
          <span className={layout.hint}>
            Créancier lié : <Link to={`/creanciers/${mail.creditorId}`}>{companyName(mail.creditor)}</Link>
          </span>
        ) : (
          // No case: a reference the sender typed is shown as they typed it, never checked nor linked.
          mail.reference && (
            <span className={layout.hint}>
              Référence indiquée par l’expéditeur : <strong>{mail.reference}</strong>
            </span>
          )
        )}
        <div className={css.body}>
          <TexteIdentifiants text={mail.body} />
        </div>
        {mail.attachment && (
          // The file of the mockup: its icon, then its whole name, which breaks rather than leaves the pane.
          <span className={css.attachment}>
            <Icone icon="file" />
            <span className={layout.hidden}>Pièce jointe : </span>
            <span className={css.attachmentName}>
              <TexteIdentifiants text={mail.attachment} />
            </span>
          </span>
        )}
        {mail.ai?.summary && (
          <SuggestionIA
            title="Analyse IA"
            facts={mail.ai.facts}
            note="Proposé par l’IA d’après le message et le dossier, à vérifier."
            headerExtra={
              <Champ
                label="Catégorie"
                hideLabel
                type="select"
                value={mail.category}
                options={emailCategory.options.map((value) => ({ value, label: EMAIL_CATEGORIES[value].label }))}
                disabled={!canAct}
                onChange={(value) => void recategorize(value)}
                layout={{ marginLeft: 'auto' }}
              />
            }
          >
            <p className={layout.body}>{mail.ai.summary}</p>
            <div className={css.aiActions}>
              <span className={layout.hint}>Actions proposées</span>
              {mail.ai.actions.map((action) =>
                canAct && /échéancier/i.test(action) ? (
                  <Bouton key={action} variant="secondary" size="sm" label={action} href={`/echeanciers?dossier=${mail.caseId}`} />
                ) : canAct ? (
                  <Bouton key={action} variant="secondary" size="sm" label={action} href={`/debiteurs/${mail.caseId}`} />
                ) : (
                  <Badge key={action} label={action} tone="marine" size="md" />
                ),
              )}
            </div>
            {mail.recategorized && (
              <span role="status" className={layout.hint}>
                Catégorie corrigée : la correction est enregistrée et améliore le tri.
              </span>
            )}
          </SuggestionIA>
        )}
        {mail.replies.map((item) => (
          <Alerte
            key={item.id}
            tone={item.status === 'SENT' ? 'neutral' : 'danger'}
            title={item.status === 'SENT' ? `Votre réponse · ${item.when}` : 'Échec de l’envoi par OVH'}
            text={item.status === 'SENT' ? item.text : `${item.text} — Le message n’est pas parti ; il n’est pas envoyé par un autre service.`}
            actionLabel={item.status === 'FAILED' && canAct ? 'Nouvelle tentative' : undefined}
            onAction={() => send(item.text)}
          />
        ))}
        {!canAct && <Alerte tone="info" compact icon="lock" text="Lecture seule : ce dossier est suivi par un autre collaborateur." />}
        {unreachable && <Alerte tone="info" compact text="Aucune adresse e-mail laissée : rien ne peut être répondu d’ici." />}
        {canAct && !unreachable && mail.category !== 'BOUNCE' && (
          // The answer, apart from the message read: a line above it and its own title.
          <section aria-labelledby="reponse-titre" className={css.composer}>
            <div className={css.composerHead}>
              <h3 id="reponse-titre" className={css.composerTitle}>
                Répondre à {mail.from}
                {/* The space stays out of the span: kept in the name read by a screen reader. */}
                {!inSpace && (
                  <>
                    {' '}
                    <span className={css.composerFrom}>
                      · de{' '}
                      <strong>
                        <Address value={emailText(sender.address)} />
                      </strong>
                    </span>
                  </>
                )}
              </h3>
              {mail.ai && (
                <Bouton
                  variant="secondary"
                  size="sm"
                  icon="sparkle"
                  label={
                    mail.ai.draft
                      ? drafted
                        ? 'Brouillon IA inséré'
                        : 'Brouillon IA'
                      : drafting
                        ? 'Brouillon IA en préparation…'
                        : mail.ai.draftable
                          ? 'Brouillon IA'
                          : 'Brouillon IA indisponible'
                  }
                  disabled={mail.ai.draft ? drafted : drafting || !mail.ai.draftable}
                  onPress={() => {
                    // Asked first, then inserted by a click once written: never put in the answer by itself.
                    if (!mail.ai?.draft) return void askDraft();
                    setReply(mail.ai.draft);
                    setDrafted(true);
                    setTemplate('');
                  }}
                />
              )}
            </div>
            <ChampChoix
              label="Modèle"
              value={template}
              options={[{ value: '', label: 'Aucun (message libre)' }, ...templates.map((item) => ({ value: item.id, label: item.name }))]}
              onChange={(id) => {
                const before = reply;
                setTemplate(id);
                const next = templates.find((item) => item.id === id);
                if (!next) return;
                const wasDrafted = drafted;
                setReply(next.text);
                // The text no longer comes from the AI.
                setDrafted(false);
                if (before.trim())
                  toast({
                    message: `Modèle « ${next.name} » inséré.`,
                    undo: () => {
                      setReply(before);
                      setDrafted(wasDrafted);
                      setTemplate('');
                    },
                  });
              }}
            />
            {inSpace ? (
              // The portal of payment shows a plain text: no marks there.
              <Champ label="Votre réponse" type="textarea" rows={6} maxLength={PORTAL_TEXT} value={reply} onChange={setReply} />
            ) : (
              <EditeurTexte label="Votre réponse" value={reply} onChange={setReply} />
            )}
            {capped !== null && (
              <PlafondAtteint
                what="Cet e-mail"
                details={[
                  { k: 'Destinataire', v: emailText(mail.email) },
                  ...(mail.caseId ? [{ k: 'Dossier', v: `${companyName(mail.debtor)} · ${mail.reference}` }] : []),
                ]}
                onOverride={(reason) => post(capped, reason)}
                onDismiss={() => setCapped(null)}
              />
            )}
            {drafted && (
              // In the violet of the assistant, with its sparkle, as the mockup.
              <span role="status" className={css.aiNote}>
                <Icone icon="sparkle" size={14} />
                <span>Brouillon proposé par l’IA : relisez et complétez avant d’envoyer. Les mentions obligatoires sont ajoutées par le modèle.</span>
              </span>
            )}
            {!inSpace && quotaLeft <= QUOTA_WARNING && (
              <Alerte
                tone={quotaLeft <= 0 ? 'danger' : 'warning'}
                compact
                text={
                  quotaLeft <= 0
                    ? `Quota OVH atteint pour ${emailText(sender.address)} (${sender.hourlyQuota} e-mails par heure). Réessayez dans l’heure ; le message est conservé.`
                    : `Encore ${quotaLeft} envois possibles cette heure depuis votre boîte.`
                }
              />
            )}
            {refusal && <Alerte tone="danger" compact title="Réponse non envoyée" text={refusal} />}
            {/* « Envoyer » stays at the end of the line, even under the box once the line is too short. */}
            <div className={css.composerFoot}>
              {statementOffered && <Case label="Joindre le relevé de compte" checked={statement} onToggle={setStatement} />}
              <Bouton label="Envoyer" icon="send" disabled={!reply.trim() || (!inSpace && quotaLeft <= 0)} onPress={() => send(reply)} />
            </div>
          </section>
        )}
      </div>
    </article>
  );
}
