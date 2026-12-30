import { companyName, formatCents, handlesAsManager, measureSms, PLACEHOLDER, smsData, smsTemplates, type SmsThread } from '@legarec/contracts';
import {
  AffichageCompact,
  Alerte,
  Avatar,
  Badge,
  Bouton,
  Case,
  Champ,
  EtatListe,
  PageHeader,
  Pagination,
  SuggestionIA,
  Toolbar,
  useConfirm,
  useToast,
  ChampChoix,
  useShortcut,
  BoutonLibre,
  ElementChoix,
  Faits,
  ListeElements,
} from '@legarec/ui';
import { use, useEffect, useEffectEvent, useState, type KeyboardEvent } from 'react';
import { ApiError } from '../../app/api';
import { Link, useLocation } from 'react-router';
import { isContactCap, PlafondAtteint } from '../../app/contactCap';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi, useChange } from '../../app/data';
import { soonAt } from '../../app/features';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import { pageOf } from '../../shared/paging';
import { listState, matches } from '../../shared/listState';
import { sendWithKeys } from '../emails/sendKeys';
import panes from '../emails/MailWindow.module.css';
import { CaseLink } from './CaseLink';
import css from './Sms.module.css';
import { SMS_STATUS, SmsMessages, SmsPane, useSmsMenu } from './SmsPane';

// Straight apostrophes and no « ê » or « ç »: the message keeps 160 characters per SMS.
const QUICK = [
  ['RIB / espace de paiement', 'Bonjour, voici le lien de votre espace : RIB, consignes et messages. Merci.'],
  ['Confirmer une promesse', 'Merci, nous notons votre règlement prévu le [DATE]. Bonne journée.'],
  ['Proposer un échéancier', 'Nous pouvons vous proposer un paiement en plusieurs fois. Souhaitez-vous un rappel ?'],
  ['Demander un rappel', 'Pouvez-vous nous rappeler au 01 87 88 02 98 (lun-ven 9h-19h) ? Merci.'],
] as const;
const DRAFT_ID = 'sms-draft';
/** After this long without a draft of the assistant, the screen stops reading again: the worker may be stopped. */
const AI_WAIT_MS = 90_000;
/** How long a conversation passed with the arrows stays shown before it is read for the whole firm. */
const READ_AFTER_MS = 1_500;
/** The draft of the assistant is there, or none will be written (refused by a guard, budget spent): nothing to wait for. */
const settled = (item: SmsThread | undefined) => !item?.ai || item.ai.draft !== null || !item.ai.draftable;
/** What became of the draft of the assistant on a conversation: applied (with the text it replaced), or ignored. */
type Suggestion = { thread: string; status: 'applied' | 'ignored'; before: string };
type Filter = 'all' | 'unread' | 'todo' | 'unlinked';
const FILTERS: [Filter, string, (item: SmsThread) => boolean][] = [
  ['all', 'Toutes', (item) => item.linked],
  ['unread', 'Non lues', (item) => item.linked && item.unread > 0],
  ['todo', 'À traiter', (item) => item.linked && item.status !== 'SETTLED' && (item.unread > 0 || item.messages.some((message) => message.failed))],
  ['unlinked', 'Non rattachés', (item) => !item.linked],
];

export function SmsPage() {
  const user = useCurrentUser();
  const scope = useCreditorScope();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  /** The conversation whose draft was asked to the assistant (question 376): read again until it comes. */
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const { data, isPending, error, refetch } = useApi(smsData, '/sms', {
    refetchInterval: (query) => (awaiting && !settled(query.state.data?.threads.find((item) => item.id === awaiting)) ? 4_000 : false),
  });
  useEffect(() => {
    if (!awaiting) return;
    const timer = window.setTimeout(() => setAwaiting((current) => (current === awaiting ? null : current)), AI_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [awaiting]);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  /** A conversation opened from the exchanges of a case (10/12/2026). */
  const opened = (useLocation().state as { conversation?: string } | null)?.conversation ?? null;
  const [selected, setSelected] = useState<string | null>(opened);
  /** What is being written, by conversation: reading another one loses nothing. `ai`: it starts from the draft of the assistant. */
  const [drafts, setDrafts] = useState<Record<string, { text: string; ai: boolean }>>({});
  /** Read just now: it stays in « Non lues » while it is on screen. */
  const [kept, setKept] = useState<string | null>(null);
  const [withLink, setWithLink] = useState(true);
  /** The SMS the cap of contacts stopped (question 241), with what it said: nothing has left. */
  const [capped, setCapped] = useState<{ id: string; text: string; details: { k: string; v: string }[] } | null>(null);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const threads = data?.threads ?? [];
  const test = FILTERS.find(([id]) => id === filter)?.[2] ?? (() => true);
  const rows = threads.filter(
    (item) =>
      (test(item) || (item.id === kept && item.linked && filter !== 'unlinked')) &&
      (scope.id === 'all' || !item.linked || item.creditorId === scope.id) &&
      matches(query, item.name, item.contact, item.phone, item.creditor),
  );
  const current = rows.find((item) => item.id === selected) ?? rows[0];
  const draft = (current && drafts[current.id]?.text) ?? '';
  /** Said with the sending, for the journal of the assistant. */
  const drafted = !!(current && drafts[current.id]?.ai);
  const write = (text: string, ai = drafted, id = current?.id) => {
    if (id) setDrafts((all) => ({ ...all, [id]: { text, ai: ai && !!text } }));
  };
  const paged = pageOf(rows, page, size);
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucune conversation',
    emptyText: 'Les réponses des débiteurs aux SMS de relance apparaissent ici.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });
  // The address of the portal is given by the API: the text leaves as it is shown, never with a value between brackets. A
  // template that already says it does not get it twice.
  const linked = !!data && draft.includes(data.portalLink);
  const full = draft.trim() ? `${draft.trim()}${withLink && data && !linked ? ` ${data.portalLink}` : ''} ${data?.stopNotice ?? ''}` : '';
  const blank = PLACEHOLDER.exec(draft)?.[0];
  const size_ = measureSms(full);
  const markRead = (item: SmsThread) => {
    if (item.unread > 0 && item.canAct !== false) void change(`/sms/${item.id}/read`);
  };
  const pick = (item: SmsThread) => {
    setSelected(item.id);
    setKept(item.id);
    setPassed(null);
    markRead(item);
  };
  /** Shown by the arrows, on the way to another perhaps: read once it stays. */
  const [passed, setPassed] = useState<string | null>(null);
  const stay = useEffectEvent(() => {
    const item = rows.find((row) => row.id === passed);
    if (item) markRead(item);
  });
  useEffect(() => {
    if (!passed) return;
    const timer = window.setTimeout(stay, READ_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [passed]);
  /** Up and down arrows, Home and End move between the conversations and show each one. */
  const step = (event: KeyboardEvent<HTMLUListElement>) => {
    const to = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-id]')];
    if (to === undefined || buttons.length === 0) return;
    event.preventDefault();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[Math.min(Math.max(at + to, 0), buttons.length - 1)]!;
    next.focus();
    const id = next.dataset.id!;
    setSelected(id);
    setKept(id);
    setPassed(id);
  };
  const post = async (id: string, text: string, capOverride?: string) => {
    await change(`/sms/${id}/messages`, { body: { text, ...(capOverride ? { capOverride } : {}), ...(drafted ? { aiDraft: true } : {}) } });
    write('', false, id);
    setSuggestion(null);
    setCapped(null);
    toast({ message: capOverride ? 'SMS envoyé, en dérogation au plafond de contacts.' : 'SMS envoyé.' });
  };
  const send = (item: SmsThread) =>
    confirm({
      tone: item.stopped ? 'danger' : 'primary',
      title: `Envoyer ce SMS à ${item.contact} ?`,
      body: item.stopped
        ? 'Ce numéro a répondu STOP : seul un message indispensable doit être envoyé. Le gestionnaire est prévenu.'
        : 'Le SMS part immédiatement et est ajouté à l’historique du dossier.',
      confirmLabel: 'Envoyer le SMS',
      details: [
        { k: 'Débiteur', v: companyName(item.name) },
        { k: 'Numéro', v: item.phone },
        { k: 'Message', v: full },
        { k: 'Facturation', v: `${size_.segments} SMS · ${size_.length} caractères` },
      ],
      onConfirm: async () => {
        try {
          await post(item.id, full);
        } catch (error) {
          if (!isContactCap(error)) throw error;
          setCapped({
            id: item.id,
            text: full,
            details: [
              { k: 'Débiteur', v: companyName(item.name) },
              { k: 'Numéro', v: item.phone },
              { k: 'Message', v: full },
            ],
          });
        }
      },
    });
  // The debtor asked again for SMS: the STOP is lifted, after a confirmation, by the manager (or the Director on their cases).
  const liftStop = (item: SmsThread) =>
    confirm({
      title: `Lever le STOP de ${item.contact} ?`,
      body: 'Les SMS, automatiques et de l’équipe, pourront de nouveau partir vers ce numéro. Un nouveau STOP les arrête aussitôt.',
      confirmLabel: 'Lever le STOP',
      details: [
        { k: 'Débiteur', v: companyName(item.name) },
        { k: 'Numéro', v: item.phone },
      ],
      check: { label: 'Le débiteur a demandé à recevoir de nouveau des SMS', required: true },
      onConfirm: async () => {
        await change(`/sms/${item.id}/stop-lift`, { body: { debtorAsked: true } });
        toast({ message: 'STOP levé : les SMS peuvent de nouveau partir vers ce numéro.' });
      },
    });
  /** « Brouillon IA »: asked to the assistant, written by the worker, shown here a moment later; never sent by itself. */
  const askDraft = async (item: SmsThread) => {
    try {
      await change(`/sms/${item.id}/ai-draft`);
      setAwaiting(item.id);
      toast({ message: 'Brouillon IA demandé : il s’affiche ici dans quelques instants.' });
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : null;
      toast({
        tone: 'danger',
        message:
          code === 'AI_OFF'
            ? 'Les brouillons de l’IA sont désactivés.'
            : code === 'AI_REFUSED'
              ? 'Aucun autre brouillon n’est proposé pour ce SMS.'
              : code === 'STOPPED'
                ? 'Ce numéro a répondu STOP : aucun brouillon n’est proposé.'
                : error instanceof ApiError && error.status === 429
                  ? 'Trop de demandes en une heure : réessayez plus tard.'
                  : 'La demande n’a pas abouti. Réessayez dans un instant.',
      });
    }
  };
  const compact = use(AffichageCompact);
  // A read-only conversation offers no action at all.
  const canWrite = !!current?.linked && current.canAct !== false;
  /** The templates of SMS, filled with the case of the conversation (30/12/2026): one is put in the field, never sent by itself. */
  const templates = useApi(smsTemplates, `/sms/${current?.id ?? ''}/templates`, { enabled: canWrite });
  const models = (canWrite && templates.data?.items) || [];
  const model = current && (
    <ChampChoix
      label="Modèle"
      hideLabel={compact}
      placeholder={templates.data && models.length === 0 ? 'Aucun modèle pour ce dossier' : compact ? 'Modèle…' : 'Choisir un modèle…'}
      disabled={models.length === 0}
      value={models.find((item) => item.text === draft)?.id ?? ''}
      options={models.map((item) => ({ value: item.id, label: item.name, hint: compact ? undefined : item.text }))}
      onChange={(id) => {
        const text = models.find((item) => item.id === id)?.text;
        if (!text || text === draft) return;
        const before = { text: draft, ai: drafted, id: current.id };
        write(text, false);
        document.getElementById(DRAFT_ID)?.focus();
        if (before.text.trim()) toast({ message: 'Modèle inséré à la place de votre texte.', undo: () => write(before.text, before.ai, before.id) });
      }}
    />
  );
  const startNew = () => {
    const erased = draft;
    const id = current?.id;
    write('');
    document.getElementById(DRAFT_ID)?.focus();
    if (erased.trim()) toast({ message: 'Message effacé.', undo: () => write(erased, false, id) });
  };
  const answer = () => document.getElementById(DRAFT_ID)?.focus();
  const menu = useSmsMenu((item) => {
    pick(item);
    // Once its conversation is drawn.
    window.setTimeout(answer);
  });
  useShortcut((event) => {
    if (!compact || event.key.toLowerCase() !== 'r' || !canWrite) return;
    event.preventDefault();
    answer();
  });
  const assistant = current?.ai?.draft ? (
    <SuggestionIA
      title="Brouillon IA"
      subtitle="Réponse au dernier SMS reçu, d’après le dossier"
      status={suggestion?.thread === current.id ? suggestion.status : 'proposed'}
      appliedText="Brouillon inséré dans votre SMS : relisez-le et complétez-le avant d’envoyer."
      ignoredText="Brouillon ignoré."
      onApply={() => {
        const text = current.ai?.draft ?? '';
        setSuggestion({ thread: current.id, status: 'applied', before: draft });
        write(text, true);
      }}
      onIgnore={() => setSuggestion({ thread: current.id, status: 'ignored', before: draft })}
      onUndo={() => {
        write(suggestion?.thread === current.id ? suggestion.before : '', false);
        setSuggestion(null);
      }}
    >
      <p className={layout.body}>{current.ai.draft}</p>
    </SuggestionIA>
  ) : (
    current?.ai && (
      <span className={layout.inline}>
        <Bouton
          variant="ai"
          size="sm"
          icon="sparkle"
          label={
            awaiting === current.id && current.ai.draftable
              ? 'Brouillon IA en préparation…'
              : current.ai.draftable
                ? 'Brouillon IA'
                : 'Brouillon IA indisponible'
          }
          disabled={awaiting === current.id || !current.ai.draftable}
          onPress={() => void askDraft(current)}
        />
      </span>
    )
  );
  const stoppedByCap = current && capped?.id === current.id && (
    <PlafondAtteint what="Ce SMS" details={capped.details} onOverride={(reason) => post(capped.id, capped.text, reason)} onDismiss={() => setCapped(null)} />
  );
  const composer = current && (
    <div className={css.writing} onKeyDownCapture={sendWithKeys(!!draft.trim() && !blank, () => void send(current))}>
      {current.ai?.draft && assistant}
      <div className={css.helps}>
        <ChampChoix
          label="Réponse rapide"
          hideLabel
          placeholder="Réponse rapide…"
          value={QUICK.find(([, text]) => text === draft)?.[0] ?? ''}
          options={QUICK.map(([label]) => ({ value: label, label }))}
          onChange={(label) => {
            const text = QUICK.find(([name]) => name === label)?.[1];
            if (text) write(text, false);
            answer();
          }}
        />
        {model}
        {!current.ai?.draft && assistant}
      </div>
      <Champ
        fieldId={DRAFT_ID}
        label="Votre SMS"
        type="textarea"
        rows={3}
        value={draft}
        placeholder={`Écrire un SMS à ${current.contact}…`}
        onChange={(text) => write(text)}
      />
      {stoppedByCap}
      <div className={css.foot}>
        <Case label="Ajouter le lien de l’espace paiement" checked={withLink || linked} disabled={linked} onToggle={setWithLink} />
        <span className={css.count} aria-live="polite">
          {size_.unicode && (
            <span className={layout.danger}>{`Les caractères ${size_.unicodeChars.join(' ')} font passer le SMS de 160 à 70 caractères.`}</span>
          )}
          {blank && <span className={layout.danger}>{`Remplacez ${blank} avant l’envoi.`}</span>}
          <span className={size_.segments > 1 ? layout.danger : layout.hint}>
            {full
              ? `${size_.length} caractères · ${size_.segments} SMS facturé${size_.segments > 1 ? 's' : ''} · « STOP » compris`
              : 'Mention « STOP » ajoutée automatiquement'}
          </span>
        </span>
        <Bouton label="Envoyer" icon="send" disabled={!draft.trim() || !!blank} onPress={() => void send(current)} />
      </div>
    </div>
  );
  const s = data?.stats;
  return (
    <>
      <PageHeader
        title="SMS"
        loading={isPending}
        description="Échanges avec les débiteurs"
        statsLabel="Indicateurs SMS"
        stats={
          s === null
            ? undefined
            : [
                // The API counts the last 30 days, each figure alike (06/12/2026).
                { label: 'Envoyés', value: s ? s.sent.toLocaleString('fr-FR') : '', sub: 'sur 30 jours' },
                { label: 'Taux de réponse', value: s ? `${s.answerRate.toLocaleString('fr-FR')} %` : '', sub: 'sur 30 jours' },
                { label: 'Distribués', value: s ? `${s.delivered.toLocaleString('fr-FR')} %` : '', sub: 'sur 30 jours' },
                {
                  label: 'Désinscriptions (STOP)',
                  value: s ? `${s.stopRate.toLocaleString('fr-FR')} %` : '',
                  sub: s ? `${s.stops} ${s.stops > 1 ? 'numéros' : 'numéro'} sur 30 jours` : '',
                },
              ]
        }
        actions={[
          // A grouped sending: the manager's, and the Developer's for the Director (question 410).
          ...(handlesAsManager(user)
            ? [{ label: 'Envoi groupé', icon: 'users' as const, href: '/documents/rediger', soon: soonAt('/documents/rediger') }]
            : []),
          // In the application the answer is always there, under the conversation: R leads to it.
          ...(canWrite && !compact ? [{ label: 'Nouveau', primary: true, kbd: 'N', onPress: startNew }] : []),
        ]}
      />
      <Toolbar
        main
        label="Filtrer les conversations"
        placeholder="Débiteur, SIRET, numéro…"
        query={query}
        onQuery={setQuery}
        tabs={FILTERS.map(([id, label, check]) => ({
          label,
          count: threads.filter(check).length,
          selected: id === filter,
          pick: () => {
            setFilter(id);
            setSelected(null);
            setKept(null);
          },
        }))}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : (rows[0]?.creditor ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
      />
      {/* Without a conversation to show, the frame is as tall as its message (24/12/2026). */}
      <div data-panes="any" className={compact ? css.window : css.shell} data-empty={(state && state.kind !== 'loading') || undefined}>
        <section aria-label="Conversations" className={compact ? `${layout.card} ${panes.list}` : css.list}>
          {rows.length > 0 && (
            <div className={css.head}>
              <strong>Conversations</strong>
              <span className={layout.hint}>
                {rows.length} affichée{rows.length > 1 ? 's' : ''}
              </span>
            </div>
          )}
          {state ? (
            <EtatListe {...state} />
          ) : (
            <ListeElements label="Liste des conversations" scrolls className={layout.scroll} onKeyDown={compact ? step : undefined}>
              {paged.shown.map((item) => {
                const last = item.messages.at(-1);
                return (
                  <ElementChoix
                    key={item.id}
                    data-id={item.id}
                    aria-current={item.id === current?.id}
                    onClick={() => pick(item)}
                    onContextMenu={
                      menu
                        ? (event) => {
                            event.preventDefault();
                            void menu(item);
                          }
                        : undefined
                    }
                    media={<Avatar title={companyName(item.name)} size={compact ? 32 : 40} />}
                    title={companyName(item.name)}
                    aside={<span className={layout.hint}>{item.time}</span>}
                    end={item.unread > 0 && <Badge label={String(item.unread)} tone="or" title={`${item.unread} non lus`} />}
                  >
                    <span className={css.creditor}>{companyName(item.creditor)}</span>
                    <span className={`${layout.muted} ${layout.ellipsis}`} data-excerpt>
                      {last?.direction === 'OUT' && 'Vous : '}
                      {last?.text}
                    </span>
                  </ElementChoix>
                );
              })}
            </ListeElements>
          )}
          {!state && data && (
            <Pagination
              total={paged.total}
              page={paged.current}
              size={size}
              unit="conversations"
              label="Pagination des conversations"
              onPage={setPage}
              onSize={setSize}
            />
          )}
        </section>
        {current && compact && (
          <SmsPane item={current} onLift={() => void liftStop(current)}>
            {current.canAct === false ? (
              <div className={css.writing}>
                <Alerte tone="info" compact icon="lock" text="Lecture seule : ce dossier est suivi par un autre collaborateur." />
              </div>
            ) : current.linked ? (
              composer
            ) : (
              <CaseLink
                thread={current}
                onLinked={() => {
                  setFilter('all');
                  setSelected(current.id);
                }}
              />
            )}
          </SmsPane>
        )}
        {current && !compact && (
          <>
            <section aria-label="Conversation" className={css.conversation}>
              <div className={css.head}>
                <span className={layout.text}>
                  <strong>{companyName(current.name)}</strong>
                  <span className={layout.hint}>
                    {current.contact} · {current.phone}
                  </span>
                </span>
                {(current.canAct !== false || (current.caseId && !current.linked)) && (
                  <span className={layout.inline}>
                    {current.canAct !== false && <Bouton variant="secondary" size="sm" label="Appeler" icon="phone" href="/appels" soon={soonAt('/appels')} />}
                    {/* The panel « Dossier » beside it already leads there. */}
                    {current.caseId && !current.linked && (
                      <Bouton variant="secondary" size="sm" label="Ouvrir le dossier" href={`/debiteurs/${current.caseId}`} />
                    )}
                  </span>
                )}
              </div>
              {current.stopped && (
                <div className={layout.text}>
                  <Alerte
                    tone="warning"
                    compact
                    text="Ce numéro a répondu STOP : les SMS automatiques sont arrêtés et le gestionnaire du dossier est prévenu."
                  />
                  {current.canLift && (
                    <span className={layout.inline}>
                      <Bouton variant="secondary" size="sm" label="Lever le STOP" onPress={() => liftStop(current)} />
                    </span>
                  )}
                </div>
              )}
              <ol className={css.thread}>
                <SmsMessages item={current} />
              </ol>
              {current.canAct === false ? (
                <div className={css.composer}>
                  <Alerte tone="info" compact icon="lock" text="Lecture seule : ce dossier est suivi par un autre collaborateur." />
                </div>
              ) : current.linked ? (
                <div className={css.composer}>
                  <div className={layout.chips}>
                    <span className={layout.muted}>Réponses rapides :</span>
                    {QUICK.map(([label, text]) => (
                      <BoutonLibre
                        key={label}
                        className={layout.chip}
                        onClick={() => {
                          // The text no longer comes from the assistant.
                          write(text, false);
                        }}
                      >
                        {label}
                      </BoutonLibre>
                    ))}
                  </div>
                  {model}
                  {assistant}
                  <Champ
                    fieldId={DRAFT_ID}
                    label="Votre SMS"
                    type="textarea"
                    rows={3}
                    value={draft}
                    placeholder={`Écrire un SMS à ${current.contact}…`}
                    onChange={(text) => write(text)}
                  />
                  <Case label="Ajouter le lien de l’espace paiement" checked={withLink || linked} disabled={linked} onToggle={setWithLink} />
                  {stoppedByCap}
                  <div className={layout.between}>
                    <span className={layout.text} aria-live="polite">
                      <span className={size_.segments > 1 ? layout.danger : layout.hint}>
                        {size_.length} caractères · {size_.segments} SMS facturé{size_.segments > 1 ? 's' : ''} · limite {size_.limit}
                      </span>
                      {size_.unicode && (
                        <span className={layout.danger}>{`Les caractères ${size_.unicodeChars.join(' ')} font passer le SMS de 160 à 70 caractères.`}</span>
                      )}
                      <span className={layout.hint}>Mention « STOP » ajoutée automatiquement</span>
                      {blank && <span className={layout.danger}>{`Remplacez ${blank} avant l’envoi.`}</span>}
                    </span>
                    <span className={layout.inline}>
                      <Bouton variant="secondary" label="Programmer" soon />
                      <Bouton label="Envoyer" icon="send" disabled={!draft.trim() || !!blank} onPress={() => send(current)} />
                    </span>
                  </div>
                </div>
              ) : (
                <CaseLink
                  thread={current}
                  onLinked={() => {
                    setFilter('all');
                    setSelected(current.id);
                  }}
                />
              )}
            </section>
            {current.linked && (
              <aside className={css.context} aria-label="Contexte du dossier">
                <section>
                  <h2>Dossier</h2>
                  <div className={layout.text}>
                    <Link to={`/debiteurs/${current.caseId}`} className={layout.strong}>
                      {companyName(current.name)}
                    </Link>
                    <span className={layout.muted}>Pour le compte de {companyName(current.creditor)}</span>
                  </div>
                  <Faits
                    items={[
                      ['Montant dû', current.due === null ? '—' : formatCents(current.due)],
                      ['Retard', current.late],
                      ['Statut', current.status && <Badge label={SMS_STATUS[current.status][0]} tone={SMS_STATUS[current.status][1]} />],
                      ['Consentement SMS', current.stopped ? 'Retiré (STOP)' : 'Actif'],
                    ]}
                  />
                </section>
                {current.canAct !== false && (
                  <section>
                    <h2>Actions</h2>
                    <Bouton variant="secondary" size="sm" full label="Enregistrer une promesse" href="/echeanciers" />
                    <Bouton variant="secondary" size="sm" full label="Proposer un échéancier" href="/echeanciers" />
                    <Bouton variant="secondary" size="sm" full label="Planifier un rappel" href="/relances" />
                  </section>
                )}
                <section>
                  <h2>Prochain SMS automatique</h2>
                  <p className={layout.body}>{current.next}</p>
                </section>
              </aside>
            )}
          </>
        )}
      </div>
    </>
  );
}
