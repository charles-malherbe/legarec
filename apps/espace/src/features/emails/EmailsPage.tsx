import { companyName, EMAIL_CATEGORIES, emailCategory, mailboxData, shellData, type EmailDraft, type EmailThread } from '@legarec/contracts';
import { Alerte, Onglets, PageHeader, Toolbar, useToast } from '@legarec/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { use, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api } from '../../app/api';
import { useCreditorScope } from '../../app/creditorScope';
import { useChange } from '../../app/data';
import { HostContext } from '../../app/host';
import { useTabParam } from '../../app/tabs';
import { counted } from '../../shared/groupAction';
import { listState, matches } from '../../shared/listState';
import { pageOf } from '../../shared/paging';
import type { DocumentToSend } from '../billing/billingPdf';
import { AutomaticFolder } from './AutomaticFolder';
import { DraftsFolder } from './DraftsFolder';
import css from './Emails.module.css';
import { FolderNav } from './FolderNav';
import { FILTER_SLUGS, FILTERS, FOLDER_SLUGS, FOLDERS, isThreadFolder, replyKeeper, SYNC_LATE_MINUTES, threadsOf, type Filter, type Mailbox } from './mailbox';
import { SEARCH_KEY, searchMailbox, useMailSearch } from './mailSearch';
import { MessageList } from './MessageList';
import { Reader, SUBJECT_ID } from './Reader';
import { StaffMessageForm } from './StaffMessageForm';
import { useMailbox } from './useMailbox';

interface Letter {
  to: string;
  subject: string;
  text: string;
}
/** What another screen hands over when it opens this one: never in the address (personal data, numbers). */
interface Handover {
  /** An address to write to (a contact's e-mail, anywhere in the portal). */
  to?: string;
  /** An invoice or a credit note to send to its creditor, from Facturation (V3). */
  document?: DocumentToSend;
  /** A message to write, asked by a link of another application (desktop application, 26/12/2026). */
  letter?: Letter;
  /** A conversation opened from the exchanges of a case (10/12/2026). */
  conversation?: string;
}
/** « Nouveau message » open: blank, to an address, with a document, or resuming a draft. */
interface Composer {
  to: string;
  letter?: Letter;
  document?: DocumentToSend;
  draft?: EmailDraft;
}

/** The counters of the menu, already read by the shell. */
const useCounters = () => useQuery({ queryKey: ['shell'], queryFn: () => api(shellData, '/shell'), enabled: false }).data;

/** An e-mail came while the page is open: the list is read again. Not an action of the person: it keeps no session alive. */
function useNewEmails(unread: number | undefined) {
  const client = useQueryClient();
  const last = useRef(unread);
  useEffect(() => {
    const before = last.current;
    last.current = unread;
    if (before === undefined || unread === undefined || unread <= before) return;
    void api(mailboxData, '/emails', { background: true }).then(
      (next) => client.setQueryData(['/emails'], next),
      () => undefined,
    );
    // The search on the screen too: the message that came in may be the one looked for.
    for (const { queryKey } of client.getQueryCache().findAll({ queryKey: [SEARCH_KEY], type: 'active' }))
      void searchMailbox(String(queryKey[1]), true).then(
        (next) => client.setQueryData(queryKey, next),
        () => undefined,
      );
  }, [client, unread]);
}

/** The figures of the head: none while the mailbox could not be read, rather than empty ones. */
function headStats(data: Mailbox | undefined, failed: boolean) {
  if (failed && !data) return undefined;
  const s = data?.stats;
  return [
    { label: 'Non lus', value: String(s?.unread ?? ''), sub: 'dans la boîte partagée' },
    { label: 'À traiter', value: String(s?.todo ?? ''), sub: 'échéancier, litige, rebond', tone: 'warning' as const },
    { label: 'Délai de réponse moyen', value: s?.delay ?? '', sub: 'sur 7 jours' },
    { label: 'Envoyés automatiquement', value: String(s?.automatic ?? ''), sub: 'cette semaine, via Resend' },
  ];
}

function syncStatus(minutes: number | null) {
  if (minutes === null) return { label: 'Jamais synchronisée', tone: 'warning' as const };
  return { label: `Synchronisée il y a ${minutes} min`, tone: minutes > SYNC_LATE_MINUTES ? ('warning' as const) : ('success' as const) };
}

/**
 * E-mails: the shared mailbox (reception only), the answers from each colleague's own OVH mailbox, the drafts and the
 * automatic reminders. Folders, list and reading pane side by side on a wide page; below 1280 px, the list, then the
 * message opened in its place with « Retour à la liste ».
 */
export function EmailsPage() {
  const { OwnMailbox, ownUnread } = use(HostContext);
  const unread = useCounters()?.counts.unreadEmails;
  const [box, setBox] = useTabParam({ firm: 'cabinet', own: 'personnelle' }, 'firm', 'messagerie');
  const { state } = useLocation() as { state: Handover | null };
  if (!OwnMailbox) return <FirmMailbox />;
  // What another screen hands over is for the mailbox of the firm.
  const own = box === 'own' && !state;
  return (
    <>
      <Onglets
        variant="underline"
        label="Messagerie"
        items={[
          { label: 'Messagerie du cabinet', unread, selected: !own, pick: () => setBox('firm') },
          { label: 'Mes messageries', unread: ownUnread, selected: own, pick: () => setBox('own') },
        ]}
      />
      {own ? <OwnMailbox /> : <FirmMailbox />}
    </>
  );
}

function FirmMailbox() {
  const scope = useCreditorScope();
  const mailbox = useMailbox();
  const { data, isPending, error, refetch } = mailbox;
  const change = useChange();
  const location = useLocation();
  const navigate = useNavigate();
  const [handover] = useState(() => (location.state as Handover | null) ?? {});
  // What was handed over only serves once: it must not survive in the browser history.
  useEffect(() => {
    if (handover.to || handover.letter || handover.document || handover.conversation)
      void navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [folder, setFolder] = useTabParam(FOLDER_SLUGS, 'inbox', 'boite');
  const [filter, setFilter] = useTabParam<Filter>(FILTER_SLUGS, 'all');
  const [label, setLabel] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  /** The message chosen; without one, the first of the page is shown beside the list. */
  const [selected, setSelected] = useState<string | null>(handover.conversation ?? null);
  /** The message chosen is open: where the pane replaces the list (one column), it is shown instead of the list. */
  const [reading, setReading] = useState(!!handover.conversation);
  const [composer, setComposer] = useState<Composer | null>(
    handover.to || handover.letter || handover.document
      ? { to: handover.letter?.to ?? handover.to ?? '', letter: handover.letter, document: handover.document }
      : null,
  );
  // Asked while the page is already open: a message being written is never replaced.
  const toast = useToast();
  const asked = (location.state as Handover | null)?.letter;
  const [taken, setTaken] = useState(handover.letter);
  if (asked && asked !== taken) {
    setTaken(asked);
    if (!composer) setComposer({ to: asked.to, letter: asked });
  }
  const refused = useRef(handover.letter);
  useEffect(() => {
    if (!asked || asked === refused.current) return;
    refused.current = asked;
    if (composer && composer.letter !== asked) toast({ tone: 'danger', message: 'Un message est déjà en cours. Envoyez-le ou fermez-le, puis recommencez.' });
    void navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [asked, composer, location.pathname, location.search, navigate, toast]);
  // Any filter changed, the creditor of the menu included, starts again from the first page.
  const filters = [folder, filter, label, scope.id, query, size].join('\n');
  const [applied, setApplied] = useState(filters);
  if (applied !== filters) {
    setApplied(filters);
    setPage(1);
  }
  // A conversation opened from a case is shown in its folder: an archived one is not in the inbox.
  const placed = useRef(!handover.conversation);
  useEffect(() => {
    if (placed.current || !data) return;
    placed.current = true;
    if (data.threads.find((item) => item.id === handover.conversation)?.archived) setFolder('archive');
  }, [data, handover.conversation, setFolder]);

  // The creditors of the menu: the name of the one active.
  const shell = useCounters();
  useNewEmails(shell?.counts.unreadEmails);
  const inScope = (item: { creditorId: string }) => scope.id === 'all' || item.creditorId === scope.id;
  /** The whole mailbox, asked to the database as one types (26/12/2026); the messages loaded are filtered until it answers. */
  const search = useMailSearch(query);
  const { found } = search;
  const loaded = data?.threads ?? [];
  const threads = found?.threads ?? loaded;
  const test = FILTERS.find((item) => item.id === filter)?.test ?? (() => true);
  const inFolder = threadsOf(threads, folder).filter(inScope);
  const filtered = inFolder.filter((item) => test(item) && (label === 'all' || item.category === label));
  const rows = filtered.filter(
    (item) =>
      !!found ||
      matches(query, item.from, item.email, item.subject, item.body, item.debtor, item.reference, item.siren, item.siret ?? undefined, item.creditor),
  );
  /** Found, but not in the folder shown with its filters: said, with the way there. */
  const elsewhere = found?.threads.find(
    (item) => inScope(item) && (item.archived ? folder !== 'archive' : folder !== 'inbox' || filter !== 'all' || label !== 'all'),
  );
  const paged = pageOf(rows, page, size);
  const current = rows.find((item) => item.id === selected) ?? paged.shown[0];
  const clearFilters = () => {
    setFilter('all');
    setLabel('all');
  };
  const folderName = FOLDERS.find((item) => item.id === folder)?.label ?? '';
  const state = listState({
    pending: isPending || (rows.length === 0 && search.searching),
    error,
    count: rows.length,
    query,
    empty: 'Boîte vide',
    emptyText: 'Aucun e-mail dans ce dossier pour le moment.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });
  // Empty because of a tab or a label, not because the folder is: said so, with the way back.
  const listedState =
    state?.kind === 'empty' && filtered.length === 0 && inFolder.length > 0
      ? { kind: 'noresult' as const, title: 'Aucun e-mail avec ces filtres', actionLabel: 'Effacer les filtres', onAction: clearFilters }
      : state?.kind === 'noresult' && elsewhere
        ? {
            ...state,
            title: `Aucun résultat dans « ${folderName} »`,
            text: `Le message cherché est dans « ${elsewhere.archived ? 'Archivés' : 'Boîte de réception'} ».`,
            actionLabel: 'Voir le message',
            onAction: () => {
              clearFilters();
              setFolder(elsewhere.archived ? 'archive' : 'inbox');
              setSelected(elsewhere.id);
            },
          }
        : state;
  // The tabs count what the creditor of the menu leaves in the inbox, as the list.
  const inbox = threadsOf(loaded, 'inbox').filter(inScope);

  /** The answers being written: another message read, or a new one written, loses none. */
  const [replies] = useState(replyKeeper);
  /** The figures of the page: put away until asked for (request of the user, 26/12/2026). */
  const [figures, setFigures] = useState(false);
  const stats = headStats(data, !!error);

  /** Where the pane replaces the list (one column), the list is hidden by the style: the reading starts at the subject. */
  const listRef = useRef<HTMLElement>(null);
  /** Where the focus goes once the pane or the list is shown again: the subject read, or the row of the message. */
  const [focus, setFocus] = useState<{ to: 'subject' | 'row'; id: string } | null>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!focus || !list) return;
    if (focus.to === 'row') list.querySelector<HTMLElement>(`button[data-id="${CSS.escape(focus.id)}"]`)?.focus();
    else if (getComputedStyle(list).display === 'none') {
      const subject = document.getElementById(SUBJECT_ID);
      subject?.focus({ preventScroll: true });
      subject?.closest('article')?.scrollIntoView({ block: 'start' });
    }
  }, [focus]);
  const open = (item: EmailThread) => {
    setSelected(item.id);
    setReading(true);
    setFocus({ to: 'subject', id: item.id });
    if (item.unread && item.canAct !== false) void change(`/emails/${item.id}/read`).catch(() => undefined);
  };
  const back = () => {
    setReading(false);
    if (current) setFocus({ to: 'row', id: current.id });
  };

  return (
    <>
      <PageHeader
        title="E-mails"
        loading={isPending}
        description="Messages reçus et envoyés par le cabinet"
        status={data && syncStatus(data.syncedMinutesAgo)}
        statsLabel="Indicateurs e-mails"
        stats={figures ? stats : undefined}
        statsSize="line"
        // While a message is written, its own buttons alone.
        actions={
          composer
            ? undefined
            : [
                ...(stats ? [{ label: 'Statistiques', icon: 'chart' as const, expanded: figures, onPress: () => setFigures(!figures) }] : []),
                { label: 'Actualiser', icon: 'refresh', small: true, loading: mailbox.refreshing, onPress: () => void mailbox.refresh() },
                { label: 'Modèles', href: '/parametres/modeles' },
                {
                  label: 'Rédiger',
                  primary: true,
                  kbd: 'N',
                  onPress: () => setComposer({ to: '' }),
                },
              ]
        }
      />
      {composer && data ? (
        // In the place of the list (26/12/2026): one thing at a time, with the whole width.
        <StaffMessageForm
          key={composer.draft?.id ?? 'new'}
          sender={data.sender}
          templates={data.templates}
          subjectAi={data.subjectAi}
          draft={composer.draft}
          initialTo={composer.to}
          letter={composer.letter}
          attachment={composer.document}
          recipient={
            composer.draft?.caseId && composer.draft.recipient
              ? {
                  email: composer.draft.to,
                  name: composer.draft.recipient.name,
                  reference: composer.draft.recipient.reference,
                  siret: composer.draft.recipient.siret,
                  caseId: composer.draft.caseId,
                  isDebtor: true,
                }
              : undefined
          }
          onClose={() => setComposer(null)}
        />
      ) : (
        <>
          <Toolbar
            main
            label="Filtrer les e-mails"
            placeholder="Débiteur, SIRET, objet…"
            query={query}
            onQuery={setQuery}
            // Counted once the mailbox is read: never « 0 » while it loads or failed.
            tabs={FILTERS.map((item) => ({
              label: item.label,
              count: data ? inbox.filter(item.test).length : undefined,
              selected: item.id === filter,
              pick: () => setFilter(item.id),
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
          <div
            data-panes="any"
            className={css.grid}
            data-wide={!isThreadFolder(folder) || undefined}
            data-reading={(reading && !!current && current.id === selected) || undefined}
          >
            <FolderNav
              folder={folder}
              counts={{ inbox: data?.folders.inbox, drafts: data?.folders.drafts, auto: data?.folders.automatic }}
              onFolder={setFolder}
            />
            {folder === 'drafts' && (
              <DraftsFolder
                items={data?.drafts.filter((item) => matches(query, item.to, item.subject, item.text, item.recipient?.name ?? ''))}
                failed={!!error}
                onRetry={() => void refetch()}
                searching={!!query.trim()}
                onClear={() => setQuery('')}
                onOpen={(draft) => setComposer({ to: '', draft })}
              />
            )}
            {folder === 'auto' && (
              <AutomaticFolder
                items={
                  data && [
                    ...data.automatic.filter((item) => inScope(item) && matches(query, item.debtor, item.creditor, item.subject)),
                    ...(found?.automatic ?? []).filter((item) => inScope(item) && !data.automatic.some((own) => own.id === item.id)),
                  ]
                }
                failed={!!error}
                onRetry={() => void refetch()}
                searching={!!query.trim()}
                onClear={() => setQuery('')}
              />
            )}
            {isThreadFolder(folder) && (
              <>
                <MessageList
                  notice={
                    search.failed && (
                      <Alerte
                        tone="warning"
                        compact
                        text="La recherche complète n’a pas répondu : seuls les messages récents sont cherchés."
                        actionLabel="Réessayer"
                        onAction={search.retry}
                      />
                    )
                  }
                  ref={listRef}
                  title={folderName}
                  summary={
                    // Counted once the mailbox is read; the API lists the most recent conversations only: said when there are more.
                    data && (
                      <>
                        {counted(rows.length, 'message')}
                        {search.searching && ' · recherche dans toute la messagerie…'}
                        {found && (found.more ? ' · les 200 plus récents' : ' · dans toute la messagerie')}
                        {!query.trim() &&
                          data.total > threads.length &&
                          ` · ${threads.length.toLocaleString('fr-FR')} plus récents sur ${data.total.toLocaleString('fr-FR')}`}
                      </>
                    )
                  }
                  state={listedState}
                  rows={paged.shown}
                  currentId={current?.id}
                  paging={data && { total: paged.total, page: paged.current, size, onPage: setPage, onSize: setSize }}
                  onOpen={open}
                />
                {current && data ? (
                  <Reader
                    key={current.id}
                    mail={current}
                    sender={data.sender}
                    templates={data.templates.filter((item) => item.use !== 'NEW')}
                    drafting={mailbox.drafting(current.id)}
                    onDraftAsked={() => mailbox.awaitDraft(current.id)}
                    onBack={back}
                    replies={replies}
                  />
                ) : (
                  // Nothing to read (loading, error, empty folder, no result): the list says it; the pane stays blank.
                  <div aria-hidden className={css.blankReader} />
                )}
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
