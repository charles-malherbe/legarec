import { CALL_OUTCOMES, callsData, companyName, formatCents, fullName, phoneText, siretText, type CallTarget, caseLabel } from '@legarec/contracts';
import { nativeHost, openExternal, startCall } from '@legarec/platform';
import {
  Alerte,
  Badge,
  Bouton,
  EtatListe,
  Icone,
  Identifiant,
  isShortcutBlocked,
  Onglets,
  PageHeader,
  Progression,
  TexteIdentifiants,
  Toolbar,
  useConfirm,
  useToast,
  type PageAction,
  BoutonLibre,
  CaseSeule,
  Carte,
  Chronologie,
  ElementChoix,
  ListeElements,
} from '@legarec/ui';
import { use, useCallback, useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent as KeyPress, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi } from '../../app/data';
import { HostContext } from '../../app/host';
import { CallsDemo, CallsNoApi, useCallsChange } from './callsDemo';
import { DEMO_LAST_DROP, DEMO_EXTENSIONS, demoCalls, demoRecordings } from './demo';
import { RecordingsJournal, totalLength } from './RecordingsJournal';
import layout from '@legarec/ui/layout.module.css';
import { listState, matches } from '../../shared/listState';
import { acwText, callReducer, clock, idle, nextCall, PREVIEW_SECONDS } from './callMachine';
import { CampaignPanel } from './CampaignPanel';
import { ClavierAppel } from './ClavierAppel';
import { FileTerminee } from './FileTerminee';
import css from './Calls.module.css';
import { QualificationPanel, type QualificationHandle } from './QualificationPanel';

type Data = z.infer<typeof callsData>;
const KIND = {
  CALL: { label: 'Appel', tone: 'neutral' },
  CALLBACK: { label: 'Rappel', tone: 'warning' },
  MISSED: { label: 'Manqué', tone: 'danger' },
  PROMISE: { label: 'Promesse non tenue', tone: 'danger' },
  CAMPAIGN: { label: 'Campagne', tone: 'marine' },
} as const;
const PRIORITY = { HIGH: 'Haute', MEDIUM: 'Moyenne', NORMAL: 'Normale' } as const;
const TABS = [
  ['all', 'Tous', () => true],
  ['callback', 'Rappels', (item: CallTarget) => item.kind === 'CALLBACK'],
  ['missed', 'Manqués', (item: CallTarget) => item.kind === 'MISSED'],
  ['high', 'Priorité haute', (item: CallTarget) => item.priority === 'HIGH'],
] as const;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

/** A summary being prepared by the assistant is asked again this often, until it comes (the API waits 5 minutes at most). */
const SUMMARY_POLL_MS = 5_000;

const phoneOf = ({ coordinates }: CallTarget) => {
  const phones = coordinates.filter((item) => item.kind === 'PHONE' && item.status !== 'INVALID');
  return phones.find((item) => item.primary) ?? phones[0];
};
/** ↑ and ↓ go from line to line of the queue, Home and End to its ends. */
function onQueueKey(event: KeyPress<HTMLElement>) {
  const lines = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-line]')];
  const at = lines.indexOf(document.activeElement as HTMLElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: lines.length - 1 }[event.key];
  if (at < 0 || to === undefined) return;
  event.preventDefault();
  lines[Math.max(0, Math.min(to, lines.length - 1))]?.focus();
}

export function CallsPage() {
  // The campaign chosen (question 242) stays in the address, as a tab of a page: an identifier, nothing personal.
  const [params, setParams] = useSearchParams();
  const campaign = params.get('campagne');
  const [choosing, setChoosing] = useState(false);
  const {
    data: fetched,
    isPending,
    error,
    refetch,
  } = useApi(callsData, campaign ? `/calls?campaign=${encodeURIComponent(campaign)}` : '/calls', {
    refetchInterval: (query) => (query.state.data?.targets.some((item) => item.aiPending) ? SUMMARY_POLL_MS : false),
  });
  // In production while the telephony is « Simulé » (11/12/2026): the examples in place of the queue.
  const data = useMemo(() => (fetched?.demo ? demoCalls(fetched) : fetched), [fetched]);
  const choose = (id: string | null) => {
    setChoosing(false);
    setParams(
      (before) => {
        const next = new URLSearchParams(before);
        if (id) next.set('campagne', id);
        else next.delete('campagne');
        return next;
      },
      { replace: true },
    );
  };
  const panel = choosing && <CampaignPanel current={data?.campaignId ?? null} onChoose={choose} onClose={() => setChoosing(false)} />;
  const change = { label: 'Changer de campagne', expanded: choosing, onPress: () => setChoosing(!choosing) };
  if (isPending)
    return (
      <>
        <PageHeader title="Appels" description="File d’appels du jour" />
        <Carte padding="none">
          <EtatListe kind="loading" />
        </Carte>
      </>
    );
  if (error || !data)
    return (
      <>
        <PageHeader title="Appels" description="File d’appels du jour" />
        <Carte padding="none">
          <EtatListe kind="error" onAction={() => void refetch()} />
        </Carte>
      </>
    );
  if (data.targets.length === 0)
    return (
      <>
        <PageHeader title="Appels" description={`Campagne « ${data.campaign} »`} actions={[change]} />
        {panel}
        <FileTerminee data={data} onChoose={choose} />
      </>
    );
  return (
    <CallsDemo.Provider value={data.demo}>
      <CallsNoApi.Provider value={data.demo || data.licence === 'WITHOUT_API'}>
        <Workspace key={data.campaignId ?? 'day'} data={data} onRetry={() => void refetch()} campaignAction={change} campaignPanel={panel} />
      </CallsNoApi.Provider>
    </CallsDemo.Provider>
  );
}

function Workspace({
  data,
  onRetry,
  campaignAction,
  campaignPanel,
}: {
  data: Data;
  onRetry: () => void;
  campaignAction: PageAction;
  campaignPanel: ReactNode;
}) {
  const scope = useCreditorScope();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { ownIncomingCall } = use(HostContext);
  const change = useCallsChange();
  // The licence of 4 extensions, 3CX without an API key (19/12/2026), as the demonstration shows it (mock-up of 13/12/2026):
  // the call starts in the 3CX app of the extension, Legarec times it and keeps its sheet; mute, hold and transfer stay in
  // 3CX; no missed calls.
  const noKey = data.demo || data.licence === 'WITHOUT_API';
  // « Appels enregistrés », a section of the page in the demonstration only (question 463), kept in the address.
  const [params, setParams] = useSearchParams();
  const section = data.demo && params.get('onglet') === 'enregistres' ? 'recordings' : 'queue';
  const showSection = (next: 'queue' | 'recordings') =>
    setParams(
      (before) => {
        const after = new URLSearchParams(before);
        if (next === 'recordings') after.set('onglet', 'enregistres');
        else after.delete('onglet');
        return after;
      },
      { replace: true },
    );
  const [recordings, setRecordings] = useState(demoRecordings);
  const [figures, setFigures] = useState(false);
  const today = recordings.filter((item) => item.daysAgo === 0);
  const tabs = noKey ? TABS.filter(([id]) => id !== 'missed') : TABS;
  const [state, dispatch] = useReducer(callReducer, data, (initial) => {
    const { active, targets } = initial;
    if (active) return { ...idle(active.caseId), inCall: true, secs: active.seconds, announced: active.announced };
    return idle((targets.find((item) => !item.doneOutcome) ?? targets[0]!).caseId);
  });
  /** The figures of the session: put away until asked for, as on « E-mails » (request of the user, 26/12/2026). */
  const [figures, setFigures] = useState(false);
  const [licence, setLicence] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('all');
  const [tool, setTool] = useState<'script' | 'history' | 'keypad' | 'other'>('script');
  const [collapsed, setCollapsed] = useState(() => window.innerWidth >= 1024 && window.innerWidth < 1280);
  const [transferOpen, setTransferOpen] = useState(false);
  const [mode, setMode] = useState<'announced' | 'direct'>('announced');
  const [dialed, setDialed] = useState('');
  /** The case whose summary is being asked to the assistant: until the API has answered, the panel says it is in preparation. */
  const [asking, setAsking] = useState<string | null>(null);
  const panel = useRef<QualificationHandle>(null);
  const found = data.targets.find((item) => item.caseId === state.caseId);
  // The queue is read again during a call: the debtor on the line stays, even once out of it.
  const [last, setLast] = useState(found);
  if (found && found !== last) setLast(found);
  const current = found ?? (last?.caseId === state.caseId ? last : undefined) ?? data.targets[0]!;
  const down = data.tcx === 'DOWN';
  const next = nextCall(data.targets, current.caseId);
  const phone = phoneOf(current);
  const test = tabs.find(([id]) => id === tab)?.[2] ?? (() => true);
  const rows = data.targets.filter(
    (item) =>
      test(item) &&
      (scope.id === 'all' || item.creditorId === scope.id) &&
      matches(query, item.debtor, item.siret, item.creditor, ...item.coordinates.map((entry) => entry.value)),
  );
  const queueState = listState({
    pending: false,
    error: null,
    count: rows.length,
    query,
    empty: 'Aucun appel dans ce filtre',
    emptyText: 'Les autres appels de votre file vous attendent.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.',
    onRetry,
    onClear: () => setQuery(''),
  });

  useEffect(() => {
    const timer = setInterval(() => dispatch({ type: 'tick' }), 1000);
    return () => clearInterval(timer);
  }, []);
  const dial = useCallback(
    (value: string) => {
      if (down) return;
      // The demonstration dials nothing: the call is only played on the screen.
      if (!data.demo) startCall(value);
      dispatch({ type: 'dial' });
    },
    [down, data.demo, dispatch],
  );
  /**
   * The summary of the call just ended, asked to the assistant by « Résumer » once its recording was announced, never at
   * the hang-up (question 362). A refusal is said by the panel: the sheet is then filled by hand.
   */
  const askSummary = useCallback(
    async (caseId: string) => {
      setAsking(caseId);
      try {
        await change(`/calls/${caseId}/ai-summary`);
      } catch {
        // « Le résumé de l’appel n’a pas pu être préparé » in the panel.
      } finally {
        setAsking(null);
      }
    },
    [change],
  );
  const toggleCall = useCallback(() => {
    if (state.inCall) void change(`/calls/${current.caseId}/hangup`);
    else if (!down && phone && !data.demo) startCall(phone.value);
    if (state.inCall || !down) dispatch({ type: 'toggleCall' });
  }, [change, current.caseId, data.demo, down, phone, state.inCall, dispatch]);
  /** The call prepared leaves, by itself at the end of its countdown or by « Appeler maintenant ». */
  const callNow = useCallback(() => {
    if (down || !phone) dispatch({ type: 'previewStop' });
    else dial(phone.value);
  }, [dial, down, phone, dispatch]);
  useEffect(() => {
    if (state.preview === 0) callNow();
  }, [state.preview, callNow]);
  /** Another debtor of the queue. A call not noted yet is never dropped without asking. */
  const pick = (caseId: string, then?: () => void) => {
    const go = () => {
      dispatch({ type: 'pick', caseId });
      then?.();
    };
    if (caseId === current.caseId) return then?.();
    if (!state.inCall && state.secs === 0) return go();
    confirm({
      title: 'Quitter cette fiche ?',
      body: state.inCall ? 'L’appel est en cours et son résultat n’est pas enregistré.' : 'Le résultat de cet appel n’est pas enregistré.',
      confirmLabel: 'Changer de débiteur',
      cancelLabel: 'Rester sur la fiche',
      details: [{ k: 'Débiteur', v: companyName(current.debtor) }],
      onConfirm: go,
    });
  };
  const host = nativeHost();
  /** A right click on a line of the queue, in the application: the menu of Windows or macOS. */
  const queueMenu =
    host &&
    (async (item: CallTarget) => {
      const number = phoneOf(item)?.value;
      const line = { id: '', label: '' };
      const picked = await host.menu([
        { id: 'call', label: 'Appeler', off: !number || down || state.inCall },
        { id: 'copy', label: 'Copier le numéro', off: !number },
        line,
        { id: 'case', label: 'Voir le dossier du débiteur' },
      ]);
      if (picked === 'call') pick(item.caseId, () => dial(number!));
      else if (picked === 'copy') await navigator.clipboard.writeText(phoneText(number!)).then(() => toast({ message: 'Numéro copié.' }));
      else if (picked === 'case') void navigate(`/debiteurs/${item.caseId}`);
    });
  /** The announcement of the recording; confirmed after the call, « Résumer » is offered (question 362). */
  const announce = () => dispatch({ type: 'announce' });
  const onSaved = (label: string, sent: boolean) => {
    const before = state;
    dispatch({ type: 'saved', next });
    toast({
      message: `Fiche enregistrée pour ${companyName(current.debtor)} : ${label.toLowerCase()}.`,
      // A message that left cannot be taken back.
      undo: sent
        ? undefined
        : () => {
            void change(`/calls/${current.caseId}/qualification`, { method: 'DELETE' });
            dispatch({ type: 'restore', state: before });
          },
    });
  };

  useEffect(() => {
    // The keys of the queue, not of « Appels enregistrés ».
    if (section === 'recordings') return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        panel.current?.save();
        return;
      }
      if (isShortcutBlocked(event)) return;
      const digit = /^Digit([1-8])$/.exec(event.code);
      if (digit && tool !== 'keypad' && tool !== 'other') {
        event.preventDefault();
        panel.current?.pick(Number(digit[1]) - 1);
        return;
      }
      const key = event.key.toLowerCase();
      // Without an API key, mute, hold and transfer are done in the 3CX app: only H ends the call (« Appel terminé »).
      if (key === 'm' && !noKey) dispatch({ type: 'mute' });
      else if (key === 'a' && !noKey) dispatch({ type: 'hold' });
      else if (key === 't' && !noKey) setTransferOpen((open) => !open);
      else if (key === 'h') toggleCall();
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [tool, toggleCall, noKey, section]);

  const status = noKey
    ? { label: '3CX sans clé API · statut des postes non disponible', tone: 'neutral' as const }
    : down
      ? { label: '3CX injoignable · mode manuel', tone: 'danger' as const }
      : state.inCall
        ? {
            label: state.hold ? '3CX · appel en attente' : `3CX · en communication · poste ${data.extension ?? '—'}`,
            tone: state.hold ? ('warning' as const) : ('success' as const),
          }
        : {
            label: state.secs > 0 ? `3CX · post-appel · poste ${data.extension ?? '—'}` : `3CX connecté · poste ${data.extension ?? '—'}`,
            tone: 'success' as const,
          };
  const s = data.stats;
  /** The figures of the page: put away until asked for, as those of E-mails (request of the user, 26/12/2026). */
  const statistics = { label: 'Statistiques', icon: 'chart' as const, expanded: figures, onPress: () => setFigures(!figures) };
  /** Out of the way while a call is on the line or its sheet is to be filled: nothing moves at the hang-up. */
  const calling = state.inCall || state.secs > 0;
  /** « Qualifier » a call recorded without its sheet: its case, in the queue. */
  const qualify = (caseId: string) => {
    showSection('queue');
    if (data.targets.some((item) => item.caseId === caseId)) pick(caseId);
  };
  const sections = data.demo && (
    <Onglets
      variant="underline"
      label="Sections de la page Appels"
      items={[
        { label: 'File d’appels', selected: section === 'queue', pick: () => showSection('queue') },
        { label: 'Appels enregistrés', count: today.length, selected: section === 'recordings', pick: () => showSection('recordings') },
      ]}
    />
  );
  const demoNotice = data.demo && (
    <Alerte
      tone="info"
      title="Démonstration"
      text="La téléphonie est en mode « Simulé » (Paramètres techniques › Téléphonie) : les débiteurs ci-dessous sont des exemples. Aucun numéro n’est composé et rien n’est enregistré dans un dossier."
    />
  );
  if (section === 'recordings') {
    const seconds = today.reduce((sum, item) => sum + item.seconds, 0);
    const attached = today.filter((item) => item.caseId).length;
    return (
      <>
        <PageHeader
          title="Appels"
          description="Appels enregistrés, conservés 6 mois"
          status={{ label: `Dernier dépôt de 3CX : ${DEMO_LAST_DROP} · ${DEMO_EXTENSIONS.length} postes`, tone: 'success' }}
          statsLabel="Appels enregistrés"
          statsSize="line"
          actions={[statistics]}
          stats={
            (figures && [
              { label: 'Appels enregistrés aujourd’hui', value: String(today.length) },
              { label: 'Durée totale', value: totalLength(seconds) },
              { label: 'Rattachés à un dossier', value: String(attached) },
              { label: 'À rattacher', value: String(today.length - attached), tone: today.length > attached ? 'warning' : undefined },
              { label: 'Transcriptions reçues', value: String(today.filter((item) => item.transcript === 'READY').length) },
            ]) ||
            undefined
          }
        />
        {sections}
        {demoNotice}
        <RecordingsJournal recordings={recordings} onChange={setRecordings} targets={data.targets} onQualify={qualify} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Appels"
        description={`Campagne « ${data.campaign} »${data.extension ? ` · poste ${data.extension}` : ''}`}
        status={status}
        statsLabel="Ma session d'appels"
        statsSize="line"
        stats={
          calling || !figures
            ? []
            : [
                s.target > 0
                  ? {
                      label: 'Objectif du jour',
                      value: `${s.calls} / ${s.target}`,
                      bar: Math.min(100, (s.calls / s.target) * 100),
                      barTone: 'marine',
                      sub: s.calls < s.target ? `${s.target - s.calls} appels restants` : 'Objectif atteint',
                    }
                  : { label: 'Appels passés', value: String(s.calls), sub: 'aujourd’hui' },
                {
                  label: 'Débiteurs joints',
                  value: String(s.reached),
                  sub: s.calls > 0 ? `${Math.round((s.reached / s.calls) * 100)} % des appels passés` : undefined,
                },
                { label: 'Promesses obtenues', value: s.promises, sub: 'aujourd’hui', tone: s.promises === '0' ? undefined : 'success' },
                { label: 'Durée moyenne', value: s.duration, sub: 'de vos appels du jour' },
                { label: 'Coordonnées corrigées', value: String(s.corrected), sub: 'aujourd’hui' },
              ]
        }
        actions={[
          ...(calling ? [] : [statistics]),
          campaignAction,
          data.pbxUrl
            ? { label: 'Ouvrir 3CX', onPress: () => openExternal(data.pbxUrl!) }
            : { label: 'Ouvrir 3CX', disabled: true, title: 'Adresse du standard à saisir dans Paramètres techniques › Secrets et clés' },
          { label: 'Appel suivant', primary: true, kbd: 'N', onPress: () => panel.current?.save() },
        ]}
      />
      {sections}
      {campaignPanel}
      {demoNotice}
      {next === null && current.doneOutcome && (
        <Alerte tone="success" title="File d’appels terminée" text="Tous les débiteurs de la file ont été appelés et leurs fiches sont enregistrées." />
      )}
      <Toolbar
        main
        label="Filtrer la file d'appels"
        tabsLabel="File d'appels"
        noSearch
        digitKeys={false}
        tabs={tabs.map(([id, label, check]) => ({ label, count: data.targets.filter(check).length, selected: id === tab, pick: () => setTab(id) }))}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : (rows[0]?.creditor ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
      />
      <div data-panes="wide" className={css.workspace} data-collapsed={collapsed || undefined}>
        {/* The call and what helps to hold it, one card (26/12/2026, request of the user). */}
        <div className={`${layout.card} ${css.centre}`}>
          <section aria-label="Appel en cours" className={css.call} data-live={state.inCall || undefined}>
            {state.preview !== null && (
              <div role="status" className={css.box}>
                <strong>Composition prévisualisée · 3CX</strong>
                <span>
                  {companyName(current.debtor)} · composition dans {state.preview} s{state.previewPaused && ' (en pause)'}
                </span>
                <Progression value={((PREVIEW_SECONDS - state.preview) / PREVIEW_SECONDS) * 100} label="Temps avant la composition" />
                <span className={layout.chips}>
                  <Bouton label="Appeler maintenant" icon="phone" variant="success" size="sm" onPress={callNow} />
                  <Bouton label="Passer ce débiteur" variant="secondary" size="sm" onPress={() => dispatch({ type: 'previewSkip', next })} />
                  <Bouton
                    label={state.previewPaused ? 'Reprendre' : 'Mettre en pause'}
                    icon="pause"
                    variant="secondary"
                    size="sm"
                    onPress={() => dispatch({ type: 'previewPause' })}
                  />
                </span>
              </div>
            )}
            <div className={css.line}>
              <span className={`${layout.text} ${css.identity}`}>
                <strong className={css.name}>{companyName(current.debtor)}</strong>
                <span>
                  {fullName(current.contact)} · {phone ? phoneText(phone.value) : 'aucun numéro valide'}
                </span>
                <span className={layout.muted}>
                  Pour le compte de {companyName(current.creditor)}
                  {current.siret && (
                    <>
                      {' '}
                      ·{' '}
                      <span className={css.together}>
                        SIRET <Identifiant value={siretText(current.siret)} />
                      </span>
                    </>
                  )}
                </span>
                <span className={layout.hint}>
                  {noKey ? (state.inCall ? 'Lancé dans l’application 3CX' : 'Par l’application 3CX') : 'Via 3CX'} · poste {data.extension ?? '—'} · présentation{' '}
                  {data.line}
                </span>
              </span>
              <dl className={css.facts}>
                <div>
                  <dt>Montant dû</dt>
                  <dd>{formatCents(current.amount)}</dd>
                </div>
                <div>
                  <dt>Retard max.</dt>
                  <dd>{current.daysLate} j</dd>
                </div>
                <div>
                  <dt>Dossier</dt>
                  <dd>
                    <Link to={`/debiteurs/${current.caseId}`} className={layout.link}>
                      <TexteIdentifiants text={caseLabel(current.siret, current.reference)} />
                    </Link>
                  </dd>
                </div>
              </dl>
              <div className={css.live}>
                <span className={css.timer} role="timer">
                  {clock(state.secs)}
                </span>
                <span role="status">
                  <Badge
                    label={
                      noKey
                        ? state.inCall
                          ? 'Appel en cours'
                          : state.secs > 0
                            ? 'Appel terminé'
                            : 'Prêt à appeler'
                        : state.inCall
                          ? state.hold
                            ? 'En attente'
                            : 'En communication'
                          : state.secs > 0
                            ? 'Post-appel'
                            : 'Prêt à appeler'
                    }
                    tone={state.inCall ? (state.hold ? 'warning' : 'success') : 'neutral'}
                    size="md"
                  />
                </span>
                {noKey && <span className={layout.hint}>chronomètre Legarec</span>}
              </div>
              <div className={css.controls}>
                {!noKey && (
                  <>
                    <Bouton
                      variant="secondary"
                      size="lg"
                      icon="mic-off"
                      label={state.muted ? 'Micro coupé' : 'Muet'}
                      title="Raccourci : M"
                      pressed={state.muted}
                      disabled={!state.inCall}
                      onPress={() => dispatch({ type: 'mute' })}
                    />
                    <Bouton
                      variant="secondary"
                      size="lg"
                      icon="pause"
                      label={state.hold ? 'Reprendre' : 'Attente'}
                      title="Raccourci : A"
                      pressed={state.hold}
                      disabled={!state.inCall}
                      onPress={() => dispatch({ type: 'hold' })}
                    />
                    <Bouton
                      variant="secondary"
                      size="lg"
                      icon="transfer"
                      label="Transférer"
                      title="Raccourci : T"
                      expanded={transferOpen}
                      disabled={!state.inCall}
                      onPress={() => setTransferOpen(!transferOpen)}
                    />
                  </>
                )}
                {noKey && state.inCall && (
                  <Bouton
                    variant="secondary"
                    size="lg"
                    label="Pas de réponse"
                    onPress={() => {
                      toggleCall();
                      panel.current?.pick(CALL_OUTCOMES.findIndex((item) => item.code === 'NO_ANSWER'));
                    }}
                  />
                )}
                <Bouton
                  variant={state.inCall ? 'danger' : 'success'}
                  size="lg"
                  icon={state.inCall ? 'phone-off' : 'phone'}
                  label={state.inCall ? (noKey ? 'Appel terminé' : 'Raccrocher') : 'Appeler'}
                  title="Raccourci : H"
                  disabled={!state.inCall && (down || !phone)}
                  onPress={toggleCall}
                />
              </div>
            </div>
            {down && (
              <Alerte
                tone="danger"
                title="3CX injoignable"
                text={`Le poste ${data.extension ?? ''} n’est plus enregistré. Les appels sont désactivés : appelez depuis le téléphone fixe et qualifiez la fiche normalement (mode manuel).`}
                actionLabel="Réessayer la connexion"
                onAction={onRetry}
              />
            )}
            {!noKey && state.inCall && state.hold && !state.transfer?.pending && (
              <div role="status" className={css.box}>
                <strong>Débiteur en attente · {clock(state.holdSecs)}</strong>
                <span>Musique d’attente 3CX · au-delà de 1 min, reprenez ou prévenez le débiteur</span>
                <span>
                  <Bouton label="Reprendre l’appel" icon="play" variant="success" kbd="A" onPress={() => dispatch({ type: 'hold' })} />
                </span>
              </div>
            )}
            {!noKey && transferOpen && state.inCall && (
              <div role="group" aria-label="Transférer vers un poste 3CX" className={css.box}>
                <strong>Transférer via 3CX</strong>
                <Onglets
                  label="Type de transfert"
                  items={[
                    { label: 'Annoncé', selected: mode === 'announced', pick: () => setMode('announced') },
                    { label: 'Direct', selected: mode === 'direct', pick: () => setMode('direct') },
                  ]}
                />
                <span className={layout.muted}>
                  {mode === 'direct'
                    ? 'Le débiteur est transféré tout de suite, sans présentation.'
                    : 'Vous parlez d’abord au collègue, puis vous finalisez le transfert.'}
                </span>
                {data.colleagues.map((item) => (
                  <Bouton
                    key={item.extension}
                    variant="secondary"
                    full
                    label={`${fullName(item.name)} · poste ${item.extension} · ${item.state}`}
                    disabled={!item.available}
                    title={item.available ? undefined : 'Indisponible dans 3CX'}
                    onPress={() => {
                      dispatch({ type: 'transfer', to: `${fullName(item.name)} (poste ${item.extension})`, mode });
                      setTransferOpen(false);
                    }}
                  />
                ))}
              </div>
            )}
            {!noKey && state.transfer && (
              <div role="status" className={css.box}>
                <span>
                  {state.transfer.pending
                    ? `Transfert annoncé vers ${state.transfer.to} : présentez le dossier, le débiteur est en attente.`
                    : `Débiteur transféré vers ${state.transfer.to}. Complétez la fiche.`}
                </span>
                {state.transfer.pending && (
                  <span className={layout.chips}>
                    <Bouton label="Finaliser le transfert" variant="success" size="sm" onPress={() => dispatch({ type: 'transferFinish' })} />
                    <Bouton label="Reprendre le débiteur" variant="secondary" size="sm" onPress={() => dispatch({ type: 'transferCancel' })} />
                  </span>
                )}
              </div>
            )}
            <label className={css.announce}>
              <CaseSeule checked={state.announced} onToggle={announce} />
              <span>
                Annonce de l’enregistrement faite au débiteur{' '}
                <span className={layout.muted}>
                  {data.demo
                    ? '· obligatoire · l’enregistrement de 3CX arrive par le serveur FTP, se rattache au dossier et est conservé 6 mois'
                    : noKey
                      ? '· obligatoire · l’enregistrement reste dans 3CX : Legarec ne le cherche pas et ne l’écoute pas'
                      : '· obligatoire · enregistrement 3CX rattaché au dossier, conservé 6 mois'}
                </span>
              </span>
            </label>
            {noKey && (
              // The firm's licence of 4 extensions (19/12/2026): said on the card it is about, its detail on demand (26/12/2026).
              <div className={css.licence}>
                <span className={layout.muted}>Muet, attente et transfert se font dans l’application 3CX : sans clé API, Legarec ne pilote pas l’appel.</span>
                <Bouton variant="link" size="sm" label="En savoir plus" expanded={licence} onPress={() => setLicence(!licence)} />
              </div>
            )}
            {noKey && licence && (
              <Alerte
                tone="info"
                compact
                title={data.demo ? 'Licence 3CX 4 postes, sans clé API' : 'Licence 3CX 4 postes, sans clé d’API'}
                text={
                  data.demo
                    ? 'L’appel part de l’application 3CX de votre poste. Legarec chronomètre l’appel et garde votre fiche ; l’enregistrement et sa transcription arrivent du serveur FTP quelques minutes après, rattachés au dossier par poste, numéro et heure.'
                    : `L’appel part de l’application 3CX de votre poste. Legarec chronomètre l’appel et garde votre fiche, mais ne suit pas l’appel chez 3CX : ${ownIncomingCall ? '' : 'pas de fenêtre d’appel entrant, '}pas d’état des postes, pas de raccrochage depuis Legarec, et aucun enregistrement n’est cherché ni écouté depuis Legarec.${ownIncomingCall ? ' Pour voir le dossier de celui qui appelle, cliquez sur « 3CX » en bas de la fenêtre.' : ''}`
                }
              />
            )}
          </section>
          <section aria-label="Outils d'appel" className={css.tools}>
            <div className={layout.tabs}>
              <Onglets
                variant="underline"
                label="Outils"
                items={[
                  { label: 'Script', selected: tool === 'script', pick: () => setTool('script') },
                  { label: 'Historique du débiteur', selected: tool === 'history', pick: () => setTool('history') },
                  // The keypad sends its tones through 3CX during the call: not without an API key.
                  ...(noKey ? [] : [{ label: 'Clavier', selected: tool === 'keypad', pick: () => setTool('keypad') }]),
                  // Without a key, a number that is in no case is handed to the 3CX app, as at the end of the queue.
                  ...(noKey && !data.demo ? [{ label: 'Autre numéro', selected: tool === 'other', pick: () => setTool('other') }] : []),
                ]}
              />
            </div>
            <div className={css.toolBody}>
              {tool === 'script' && (
                <Chronologie
                  label="Script de l’appel"
                  items={[
                    [
                      'Se présenter',
                      `Au nom de Legarec, pour le compte de ${companyName(current.creditor)}. Vérifier que l’on parle à ${fullName(current.contact)} et annoncer l’enregistrement.`,
                    ],
                    [
                      'Rappeler la créance',
                      `${formatCents(current.amount)} restent dus, retard maximal de ${current.daysLate} j. Citer les numéros de facture si demandé.`,
                    ],
                    ['Vérifier les coordonnées', 'Confirmer le numéro et l’adresse e-mail. Corriger dans « Coordonnées du débiteur » en cas d’erreur.'],
                    ['Obtenir un engagement', 'Une date et un montant précis. Sinon, proposer un échéancier (6 mois maximum sans validation).'],
                    ['Conclure', 'Reformuler l’engagement et annoncer l’e-mail de confirmation avec le lien de l’espace paiement.'],
                  ].map(([title, text], index) => ({
                    id: title!,
                    number: index + 1,
                    title,
                    lines: [
                      <span key="text" className={layout.muted}>
                        {text}
                      </span>,
                    ],
                  }))}
                />
              )}
              {tool === 'history' && (
                <div className={layout.stack}>
                  <Chronologie
                    label="Derniers échanges"
                    items={current.history.map((item) => ({
                      id: item.text,
                      title: item.channel,
                      lines: [<TexteIdentifiants key="text" text={item.text} />, item.when],
                    }))}
                  />
                  <Link to={`/debiteurs/${current.caseId}`} className={layout.link}>
                    Ouvrir la fiche complète →
                  </Link>
                </div>
              )}
              {tool === 'other' && <ClavierAppel down={down} bare />}
              {tool === 'keypad' && (
                <div className={layout.stack}>
                  <div className={layout.between}>
                    <output className={css.display}>{dialed || 'Composer un numéro'}</output>
                    <Bouton variant="ghost" icon="x" iconOnly label="Effacer le dernier chiffre" onPress={() => setDialed(dialed.slice(0, -1))} />
                  </div>
                  <div className={css.keypad}>
                    {KEYS.map((key) => (
                      <Bouton key={key} variant="secondary" size="lg" label={key} onPress={() => setDialed((dialed + key).slice(0, 15))} />
                    ))}
                  </div>
                  <Bouton label="Appeler ce numéro" icon="phone" disabled={dialed.length < 10 || down || state.inCall} onPress={() => dial(dialed)} />
                  <span className={layout.hint}>Les touches du clavier envoient des tonalités pendant l&apos;appel (serveurs vocaux).</span>
                </div>
              )}
            </div>
          </section>
        </div>
        {collapsed ? (
          <BoutonLibre className={css.rail} aria-expanded={false} aria-label={`${rows.length} Afficher la file d'appels`} onClick={() => setCollapsed(false)}>
            <Icone icon="chevron-right" size={16} />
            <strong>{rows.length}</strong>
          </BoutonLibre>
        ) : (
          <div className={css.queue}>
            <Carte
              region
              title="File d'appels"
              padding="none"
              tools={
                <>
                  {/* The number alone keeps the title, it and the button on one line (26/12/2026). */}
                  <Badge label={String(rows.length)} title={`${rows.length} affichés`} tone="marine" />
                  <Bouton label="Réduire la file d'appels" icon="chevron-left" iconOnly variant="ghost" size="xs" onPress={() => setCollapsed(true)} />
                </>
              }
            >
              {/* The search stands over the list it searches (26/12/2026): one row less above the page. */}
              <div className={css.find}>
                <Toolbar label="Rechercher dans la file d'appels" placeholder="Débiteur, SIRET, numéro…" query={query} onQuery={setQuery} />
              </div>
              {queueState ? (
                // The queue has calls (an empty one never comes here): the way back to them, never a dead end.
                <EtatListe
                  {...queueState}
                  compact
                  {...(queueState.kind === 'empty' && {
                    actionLabel: `Voir toute la file (${data.targets.length})`,
                    onAction: () => {
                      setTab('all');
                      scope.setId('all');
                    },
                  })}
                />
              ) : (
                <ListeElements onKeyDown={onQueueKey}>
                  {rows.map((item) => (
                    <ElementChoix
                      key={item.caseId}
                      data-line
                      aria-current={item.caseId === current.caseId}
                      onClick={() => pick(item.caseId)}
                      onContextMenu={
                        queueMenu
                          ? (event) => {
                              event.preventDefault();
                              void queueMenu(item);
                            }
                          : undefined
                      }
                      title={companyName(item.debtor)}
                      aside={<strong className={layout.num}>{formatCents(item.amount, { decimals: 'never' })}</strong>}
                    >
                      <span className={layout.muted}>{companyName(item.creditor)}</span>
                      <span className={layout.muted}>{item.reason}</span>
                      <span className={`${layout.between} ${css.when}`}>
                        <span className={layout.inline}>
                          <Badge label={KIND[item.kind].label} tone={KIND[item.kind].tone} />
                          <span className={layout.hint} title={item.slot}>
                            {item.slot}
                          </span>
                        </span>
                        {item.doneOutcome ? (
                          <span className={`${layout.success} ${layout.inline}`}>
                            <Icone icon="check" size={12} />
                            Qualifié
                          </span>
                        ) : (
                          <span className={`${layout.hint} ${item.priority === 'HIGH' ? layout.danger : ''}`}>{PRIORITY[item.priority]}</span>
                        )}
                      </span>
                    </ElementChoix>
                  ))}
                </ListeElements>
              )}
            </Carte>
          </div>
        )}
        <QualificationPanel
          key={current.caseId}
          ref={panel}
          target={current}
          state={state}
          dispatch={dispatch}
          // The wrap-up time is that of 3CX, read through its API: none without a key.
          acw={!noKey && !state.inCall && state.secs > 0 ? acwText(state.acw) : null}
          aiAfterCall={data.aiAfterCall}
          summaryAsked={asking === current.caseId}
          onSummarize={() => void askSummary(current.caseId)}
          onAnnounce={announce}
          onDial={dial}
          onSaved={onSaved}
        />
      </div>
    </>
  );
}
