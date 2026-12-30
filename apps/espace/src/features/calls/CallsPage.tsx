import { CALL_OUTCOMES, callsData, companyName, phoneText, type CallTarget } from '@legarec/contracts';
import { nativeHost, openExternal, startCall } from '@legarec/platform';
import { Alerte, Carte, EtatListe, isShortcutBlocked, Onglets, PageHeader, Toolbar, useConfirm, useToast, type PageAction } from '@legarec/ui';
import { use, useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi } from '../../app/data';
import { HostContext } from '../../app/host';
import { listState, matches } from '../../shared/listState';
import { CallsDemo, CallsNoApi, useCallsChange } from './callsDemo';
import { DEMO_LAST_DROP, DEMO_EXTENSIONS, demoCalls, demoRecordings } from './demo';
import { RecordingsJournal, totalLength } from './RecordingsJournal';
import { AppelEnCours } from './AppelEnCours';
import { acwText, callReducer, idle, nextCall } from './callMachine';
import { CampaignPanel } from './CampaignPanel';
import { FileAppels } from './FileAppels';
import { FileTerminee } from './FileTerminee';
import css from './Calls.module.css';
import { isTool, OutilsAppel, outilsTabs, type Outil } from './OutilsAppel';
import { QualificationPanel, type QualificationHandle } from './QualificationPanel';
import { usePlace } from './usePlace';

type Data = z.infer<typeof callsData>;
const TABS = [
  ['all', 'Tous', () => true],
  ['callback', 'Rappels', (item: CallTarget) => item.kind === 'CALLBACK'],
  ['missed', 'Manqués', (item: CallTarget) => item.kind === 'MISSED'],
  ['high', 'Priorité haute', (item: CallTarget) => item.priority === 'HIGH'],
] as const;

/** A summary being prepared by the assistant is asked again this often, until it comes (the API waits 5 minutes at most). */
const SUMMARY_POLL_MS = 5_000;

const phoneOf = ({ coordinates }: CallTarget) => {
  const phones = coordinates.filter((item) => item.kind === 'PHONE' && item.status !== 'INVALID');
  return phones.find((item) => item.primary) ?? phones[0];
};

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
  const change = { label: 'Changer de campagne', icon: 'transfer' as const, expanded: choosing, onPress: () => setChoosing(!choosing) };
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
  const today = recordings.filter((item) => item.daysAgo === 0);
  const tabs = noKey ? TABS.filter(([id]) => id !== 'missed') : TABS;
  const [state, dispatch] = useReducer(callReducer, data, (initial) => {
    const { active, targets } = initial;
    if (active) return { ...idle(active.caseId), inCall: true, secs: active.seconds, announced: active.announced };
    return idle((targets.find((item) => !item.doneOutcome) ?? targets[0]!).caseId);
  });
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('all');
  const place = usePlace();
  // What is asked first: the queue before a call, the script (or the sheet) once on the line.
  const [chosen, setChosen] = useState<{ tool: Outil; during: string | null } | null>(null);
  const called = state.inCall || state.secs > 0;
  const setTool = useCallback((tool: Outil) => setChosen({ tool, during: called ? state.caseId : null }), [called, state.caseId]);
  // The queue chosen before this call leaves its place to the script once it is dialled.
  const asked = chosen && (chosen.tool !== 'queue' || !called || chosen.during === state.caseId) ? chosen.tool : called ? 'script' : 'queue';
  // A window made larger shows the queue, the sheet and the coordinates by themselves: no tab is theirs any more.
  const tool = isTool(asked) || place === 'tabs' || (place === 'aside' && asked !== 'sheet') ? asked : 'script';
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 1280);
  const [transferOpen, setTransferOpen] = useState(false);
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
    // What is missing is said on the sheet: it opens with it.
    const save = () => {
      if (place === 'tabs') setTool('sheet');
      panel.current?.save();
    };
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        save();
        return;
      }
      if (isShortcutBlocked(event)) return;
      const digit = /^Digit([1-8])$/.exec(event.code);
      if (digit && tool !== 'keypad' && tool !== 'other') {
        event.preventDefault();
        if (place === 'tabs') setTool('sheet');
        panel.current?.pick(Number(digit[1]) - 1);
        return;
      }
      const key = event.key.toLowerCase();
      // Without an API key, mute, hold and transfer are done in the 3CX app: only H ends the call (« Appel terminé »).
      if (key === 'm' && !noKey) dispatch({ type: 'mute' });
      else if (key === 'a' && !noKey) dispatch({ type: 'hold' });
      else if (key === 't' && !noKey) setTransferOpen((open) => !open);
      else if (key === 'h') toggleCall();
      else if (key === 'n') save();
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [tool, toggleCall, noKey, section, place, setTool]);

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
          stats={[
            { label: 'Appels enregistrés aujourd’hui', value: String(today.length) },
            { label: 'Durée totale', value: totalLength(seconds) },
            { label: 'Rattachés à un dossier', value: String(attached) },
            { label: 'À rattacher', value: String(today.length - attached), tone: today.length > attached ? 'warning' : undefined },
            { label: 'Transcriptions reçues', value: String(today.filter((item) => item.transcript === 'READY').length) },
          ]}
        />
        {sections}
        {demoNotice}
        <RecordingsJournal recordings={recordings} onChange={setRecordings} targets={data.targets} onQualify={qualify} />
      </>
    );
  }

  const filters = tabs.map(([id, label, check]) => ({ label, count: data.targets.filter(check).length, selected: id === tab, pick: () => setTab(id) }));
  const parts = outilsTabs(tool, setTool, { noKey, demo: data.demo, place, waiting: rows.length });

  return (
    <>
      <PageHeader
        title="Appels"
        description={`Campagne « ${data.campaign} »${data.extension ? ` · poste ${data.extension}` : ''}`}
        status={status}
        statsLabel="Ma session d'appels"
        stats={
          calling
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
          campaignAction,
          data.pbxUrl
            ? { label: 'Ouvrir 3CX', icon: 'external', onPress: () => openExternal(data.pbxUrl!) }
            : { label: 'Ouvrir 3CX', icon: 'external', disabled: true, title: 'Adresse du standard à saisir dans Paramètres techniques › Secrets et clés' },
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
        label={place === 'tabs' ? 'Parties de l’appel' : "Filtrer la file d'appels"}
        tabsLabel={place === 'tabs' ? 'Parties de l’appel' : "File d'appels"}
        noSearch
        digitKeys={false}
        tabs={place === 'tabs' ? parts : filters}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : (rows[0]?.creditor ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
      />
      <div data-panes="any" className={css.workspace} data-place={place} data-collapsed={(place === 'all' && collapsed) || undefined}>
        {place === 'aside' && (
          <div className={css.parts}>
            <Onglets label="Autour de la fiche" items={parts} />
          </div>
        )}
        <FileAppels
          rows={rows}
          total={data.targets.length}
          current={current.caseId}
          state={queueState}
          query={query}
          onQuery={setQuery}
          collapsed={collapsed}
          onCollapsed={setCollapsed}
          onPick={(caseId) =>
            pick(caseId, () => {
              // Over the call on a small screen: once chosen, the queue makes room for it.
              if (window.innerWidth < 1024) setCollapsed(true);
              if (place === 'tabs') setTool('sheet');
            })
          }
          onMenu={queueMenu}
          tabs={place === 'all' ? null : place === 'tabs' ? filters : []}
          hidden={place !== 'all' && tool !== 'queue'}
          onAll={() => {
            setTab('all');
            scope.setId('all');
          }}
        />
        <AppelEnCours
          data={data}
          target={current}
          phone={phone}
          state={state}
          dispatch={dispatch}
          noKey={noKey}
          ownIncomingCall={ownIncomingCall}
          short={place === 'tabs'}
          transferOpen={transferOpen}
          onTransferOpen={setTransferOpen}
          onToggleCall={toggleCall}
          onCallNow={callNow}
          onSkip={() => dispatch({ type: 'previewSkip', next })}
          onNoAnswer={() => {
            toggleCall();
            panel.current?.pick(CALL_OUTCOMES.findIndex((item) => item.code === 'NO_ANSWER'));
          }}
          onRetry={onRetry}
        />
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
          place={place}
          hidden={place === 'tabs' && tool !== 'sheet'}
          coordinatesHidden={place !== 'all' && tool !== 'debtor'}
          onSaved={onSaved}
        />
        <OutilsAppel
          target={current}
          tool={tool}
          tabs={place === 'all' ? parts : null}
          hidden={!isTool(tool)}
          down={down}
          inCall={state.inCall}
          onDial={dial}
        />
      </div>
    </>
  );
}
