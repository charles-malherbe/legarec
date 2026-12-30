import {
  CALL_OUTCOMES,
  CALL_DISPUTE_REASONS,
  companyName,
  daysLater,
  emailText,
  formatCents,
  fullName,
  formatDate,
  parseCents,
  RECAP_OUTCOMES,
  SENDING_REFUSALS,
  sendingRefusal,
  TCX_CODES,
  todayInParis,
  type CallQualification,
  type CallTarget,
  type CallDisputeReason,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, Case, Champ, ChampNombre, Icone, Identifiant, Onglets, SuggestionIA, useConfirm, BoutonLibre } from '@legarec/ui';
import { useContext, useEffect, useImperativeHandle, useRef, useState, type Dispatch, type Ref } from 'react';
import { ApiError } from '../../app/api';
import { HostContext } from '../../app/host';
import { CallsDemo, CallsNoApi, useCallsChange } from './callsDemo';
import layout from '@legarec/ui/layout.module.css';
import { clock, qualificationErrors, type CallEvent, type CallState } from './callMachine';
import css from './Calls.module.css';
import { Coordinates } from './Coordinates';
import type { Place } from './usePlace';

export interface QualificationHandle {
  save: () => void;
  pick: (index: number) => void;
}
const RECALLS = [
  // The API plans it an hour after the saving: no time of the mock-up.
  ['1h', 'Dans 1 h', 'dans 1 h'],
  ['tomorrow', 'Demain 10:00', 'demain à 10:00'],
  ['friday', 'Vendredi 9:00', 'vendredi à 9:00'],
  ['custom', 'Autre date…', 'date à choisir dans l’agenda'],
] as const;
/**
 * Why the sheet was not saved, in the words of the screen; null for any other failure. The rules of a sending to the
 * debtor (SMS with the link, recap by e-mail) in the words of the firm.
 */
const REFUSALS: Record<string, string> = {
  NO_CREDITOR_ACCOUNT: 'le créancier n’a plus aucun compte actif dans son espace',
  CHANGED: 'le nombre de comptes de l’espace créancier a changé',
  CASE_CLOSED: 'le dossier est clos',
  STOPPED: 'ce numéro a répondu STOP : il ne reçoit plus de SMS',
  NO_MOBILE: 'le dossier n’a aucun numéro de mobile utilisable',
  NO_MAILBOX: 'vous n’avez pas encore de boîte e-mail OVH prête : le Directeur la crée dans Paramètres techniques',
  QUOTA: 'le nombre de messages de l’heure est atteint pour votre boîte',
};
const refusalOf = (error: unknown) => {
  if (!(error instanceof ApiError) || (error.status !== 409 && error.status !== 429)) return null;
  const code = (error.body as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') return null;
  const known = sendingRefusal.safeParse(code);
  return REFUSALS[code] ?? (known.success ? SENDING_REFUSALS[known.data] : null);
};
/** The address the recap goes to: the main usable address of the case, as the confirmation shows it. */
const recapAddress = (target: CallTarget) =>
  target.coordinates.filter((item) => item.kind === 'EMAIL' && item.status !== 'INVALID').sort((a, b) => Number(b.primary) - Number(a.primary))[0]?.value ??
  null;
const accountsText = (count: number) => `${count} compte${count > 1 ? 's' : ''} actif${count > 1 ? 's' : ''}`;
/** An amount as the field shows it, « 18 600 » or « 1 250.50 »: the decimal point of every amount (13/12/2026). */
const typedAmount = (cents: number) => formatCents(cents).replace(/\s?€$/u, '');
interface Props {
  ref: Ref<QualificationHandle>;
  target: CallTarget;
  state: CallState;
  dispatch: Dispatch<CallEvent>;
  acw: string | null;
  /** The assistant transcribes the calls whose recording was announced, and proposes their sheet (Paramètres › Assistant IA). */
  aiAfterCall: boolean;
  /** The summary of this call is being asked: the API has not answered yet. */
  summaryAsked: boolean;
  /** « Résumer »: the summary of the call ended, asked to the assistant (question 362). */
  onSummarize: () => void;
  /** The announcement of the recording, from the panel; confirmed after the call, « Résumer » is offered. */
  onAnnounce: () => void;
  onDial: (value: string) => void;
  place: Place;
  /** Where the room is short, the sheet or the coordinates are under a tab: hidden, they keep what was typed. */
  hidden?: boolean;
  coordinatesHidden?: boolean;
  /** `sent` is true when a message left: the sheet can no longer be undone. */
  onSaved: (label: string, sent: boolean) => void;
}

export function QualificationPanel({
  ref,
  target,
  state,
  dispatch,
  acw,
  aiAfterCall,
  summaryAsked,
  onSummarize,
  onAnnounce,
  onDial,
  place,
  hidden,
  coordinatesHidden,
  onSaved,
}: Props) {
  const change = useCallsChange();
  // 3CX without an API key, the licence of 4 extensions (19/12/2026), as the demonstration shows it (mock-up of 13/12/2026):
  // the code stays in Legarec. In the demonstration only, the transcription and the summary come after the call, with the
  // recording, in « Appels enregistrés »: with the real licence, no recording is fetched.
  const noKey = useContext(CallsNoApi);
  const demo = useContext(CallsDemo);
  const confirm = useConfirm();
  const first = target.invoices[0];
  const [who, setWho] = useState('main');
  const [otherName, setOtherName] = useState('');
  const [promise, setPromise] = useState(first ? typedAmount(first.amount) : '');
  // A promise for a week from today by default; a payment already made, today: both changed in the sheet.
  const [promiseDate, setPromiseDate] = useState(() => daysLater(todayInParis(), 7));
  const [method, setMethod] = useState<'TRANSFER' | 'CHEQUE'>('TRANSFER');
  const [invoices, setInvoices] = useState<string[]>(first ? [first.number] : []);
  const [months, setMonths] = useState('6');
  const [recall, setRecall] = useState<(typeof RECALLS)[number][0]>('tomorrow');
  const [reason, setReason] = useState('Marchandise ou prestation non conforme');
  const [paidOn, setPaidOn] = useState(() => todayInParis());
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState(target.note);
  const [voicemail, setVoicemail] = useState(true);
  const [smsLink, setSmsLink] = useState(false);
  const [suspend, setSuspend] = useState(true);
  // Ticked by default, as the mockup, once the creditor's space has someone to read the request (07/12/2026).
  const [askCreditor, setAskCreditor] = useState(true);
  // Unticked by default (07/12/2026, question 386): a refusal of the recap refuses the whole sheet.
  const [recap, setRecap] = useState(false);
  const [editing, setEditing] = useState(false);
  // Short of height, what the result asks for and the notes are under two tabs: neither has to be scrolled to.
  const [part, setPart] = useState<'details' | 'payment' | 'notes'>('details');
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [previous, setPrevious] = useState<{ notes: string; outcome: CallState['outcome']; promise: string; promiseDate: string; invoices: string[] } | null>(
    null,
  );
  const amount = parseCents(promise);
  const errors = qualificationErrors(state, { promise: amount, invoices, paymentReference, editing });
  const outcome = CALL_OUTCOMES.find((item) => item.code === state.outcome);
  const contact =
    who === 'main' ? target.contact : who === 'other' ? otherName || 'autre interlocuteur' : who === 'desk' ? 'standard' : 'interlocuteur non identifié';
  // Shown, not sent: the interlocutor stays as the case holds it.
  const shownContact = who === 'main' ? fullName(target.contact) : contact;
  const recallText = RECALLS.find(([id]) => id === recall)?.[2];
  const plan = Math.ceil(target.amount / Number(months) / 100) * 100;
  const accounts = target.creditorAccounts;
  const asking = askCreditor && accounts > 0;
  const recapTo = recapAddress(target);
  /** Why the recap cannot leave with this sheet, said under its box; null when it may. */
  const recapBlocked = !state.outcome
    ? 'Choisissez d’abord le résultat de l’appel.'
    : !RECAP_OUTCOMES.includes(state.outcome)
      ? 'Pas de récapitulatif quand personne n’a répondu.'
      : !recapTo
        ? 'Aucune adresse e-mail utilisable dans le dossier.'
        : state.outcome === 'DISPUTE' && suspend
          ? 'Les envois au débiteur sont suspendus par le litige.'
          : null;
  const recapping = recap && !recapBlocked && !!recapTo;

  const details = useRef<HTMLFieldSetElement>(null);
  // What the result asks for is under it: in sight at once, also when it is chosen by its key.
  useEffect(() => {
    if (state.outcome && place === 'all') details.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [state.outcome, place]);
  const pick = (index: number) => {
    const item = CALL_OUTCOMES[index];
    if (!item) return;
    dispatch({ type: 'outcome', outcome: item.code });
    setPart('details');
    setTried(false);
  };
  const save = async () => {
    if (errors.length > 0 || !state.outcome || saving) {
      setTried(true);
      setPart('details');
      return;
    }
    const sheet: CallQualification = {
      outcome: state.outcome,
      tcxCode: TCX_CODES[state.outcome],
      interlocutor: contact,
      notes,
      promise: state.outcome === 'PROMISE_TO_PAY' && amount ? { amount, date: promiseDate, method, invoices } : null,
      alreadyPaid: state.outcome === 'ALREADY_PAID' ? { paidOn, reference: paymentReference.trim() } : null,
      // The reasons offered are those of the list: the only ones the history of the case takes.
      // « Demander l'avis du créancier »: the number of accounts told, as the confirmation says it (409 CHANGED otherwise).
      dispute:
        state.outcome === 'DISPUTE'
          ? { reason: reason as CallDisputeReason, suspendReminders: suspend, askCreditor: asking, accounts: asking ? accounts : undefined }
          : null,
      absent: state.outcome === 'ABSENT' ? { voicemail, smsLink } : null,
      months: state.outcome === 'PAYMENT_PLAN' ? Number(months) : null,
      recall: state.outcome === 'CALLBACK' ? recall : null,
      announced: state.announced,
      sendRecap: recapping,
      ...(recapping && recapTo ? { recapRecipient: recapTo } : {}),
    };
    const sendings = [
      sheet.absent?.smsLink && 'SMS avec le lien de l’espace paiement',
      recapping &&
        recapTo &&
        `${state.outcome === 'PROMISE_TO_PAY' ? 'E-mail de confirmation de promesse' : 'Récapitulatif par e-mail'} à ${emailText(recapTo)}`,
      sheet.dispute?.askCreditor && `Demande d’avis dans l’espace créancier (${accountsText(accounts)}, averti${accounts > 1 ? 's' : ''} par e-mail)`,
    ].filter((item): item is string => !!item);
    const store = async () => {
      try {
        await change(`/calls/${target.caseId}/qualification`, { body: sheet });
      } catch (failure) {
        // Refused for a reason the screen can say: the queue is read again (useChange), the sheet stays as typed.
        const reason = refusalOf(failure);
        if (!reason) throw failure;
        setRefusal(reason);
        return;
      }
      onSaved(outcome?.label ?? '', sendings.length > 0);
    };
    setRefusal(null);
    if (sendings.length > 0) {
      confirm({
        title: 'Enregistrer la fiche et envoyer ?',
        body: 'Les envois partent immédiatement et sont ajoutés à l’historique du dossier.',
        details: [
          { k: 'Débiteur', v: companyName(target.debtor) },
          { k: 'Résultat', v: outcome?.label ?? '' },
          { k: 'Envois', v: sendings.join(' · ') },
        ],
        confirmLabel: 'Enregistrer et envoyer',
        onConfirm: store,
      });
      return;
    }
    setSaving(true);
    setFailed(false);
    try {
      await store();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  useImperativeHandle(ref, () => ({ save: () => void save(), pick }));

  const ai = target.ai;
  const ended = !state.inCall && state.secs > 0;
  // The call is transcribed once it has ended, never while it goes on (question 72), and only if its recording was
  // announced: during it, the assistant only waits; after it, « Résumer » asks for the summary, never the hang-up
  // (question 362); then it is prepared, and proposed.
  const aiMode =
    ai && !state.inCall
      ? 'post'
      : !aiAfterCall
        ? null
        : state.inCall
          ? state.announced
            ? 'waiting'
            : 'paused'
          : !ended
            ? null
            : !state.announced
              ? 'paused'
              : summaryAsked || target.aiPending
                ? 'preparing'
                : target.aiAsked
                  ? 'failed'
                  : 'ready';
  // The summary asked here has come: the host may say so to who went on with something else. Nothing is applied.
  const { aiReady } = useContext(HostContext);
  const awaited = useRef(false);
  useEffect(() => {
    if (aiMode === 'preparing') awaited.current = true;
    else if (awaited.current) {
      awaited.current = false;
      if (aiMode === 'post') aiReady?.('Le résumé de l’appel est prêt : il attend votre validation.');
    }
  }, [aiMode, aiReady]);
  const apply = () => {
    if (!ai) return;
    setPrevious({ notes, outcome: state.outcome, promise, promiseDate, invoices });
    dispatch({ type: 'outcome', outcome: ai.outcome });
    if (ai.amount !== null) setPromise(typedAmount(ai.amount));
    if (ai.date) setPromiseDate(ai.date);
    if (ai.invoices.length > 0) setInvoices(ai.invoices);
    setNotes(ai.summary);
    dispatch({ type: 'ai', status: 'applied' });
    void change(`/calls/${target.caseId}/ai-decision`, { body: { decision: 'ACCEPTED' } });
  };
  // What the saving does (calls.service.ts, qualify()), and nothing more: what it does not do, the collaborator does
  // themselves, and the line says from where, as the sendings « Bientôt disponible » of the sheet (question 306).
  const newTry = 'nouvel essai à planifier vous-même : « Planifier une relance » dans l’agenda des relances.';
  const promised = formatDate(promiseDate).slice(0, 5);
  const next: Record<string, string> = {
    // The promise holds every reminder of the case until its day included (question 218): a text to validate.
    PROMISE_TO_PAY: `relances suspendues jusqu’au ${promised} inclus · contrôle du paiement le ${promised}, à faire vous-même · s’il n’est pas reçu, « Envoyer une relance » depuis la fiche du dossier dès le lendemain.`,
    PAYMENT_PLAN: `proposition de ${months} mensualités à envoyer vous-même : « Proposer un échéancier » depuis la fiche du dossier.`,
    CALLBACK:
      recall === 'custom'
        ? 'rappel à planifier vous-même : « Planifier une relance » dans l’agenda des relances.'
        : `rappel ${recallText}, ajouté à votre file d’appels et à l’agenda.`,
    DISPUTE: `${suspend ? 'relances suspendues · ' : ''}avis de ${companyName(target.creditor)} ${asking ? 'demandé dans son espace, onglet « Demandes ».' : 'à demander vous-même : « Demander au créancier » depuis la fiche du dossier.'}`,
    ALREADY_PAID: 'paiement à vérifier et justificatif à demander vous-même, depuis la fiche du dossier : « Enregistrer un paiement », « Écrire un e-mail ».',
    ABSENT: `${smsLink ? 'SMS avec le lien de l’espace paiement envoyé au mobile · ' : ''}${newTry}`,
    NO_ANSWER: newTry,
    WRONG_NUMBER: 'appeler un autre numéro du débiteur, ou en trouver un vous-même et l’ajouter avec « Saisir le bon numéro ».',
  };

  const split = place !== 'all' && !!state.outcome && state.outcome !== 'NO_ANSWER';
  const paid = split && state.outcome === 'PROMISE_TO_PAY';
  return (
    <>
      <section aria-labelledby="qualif-titre" hidden={hidden} className={`${layout.card} ${css.panel}`}>
        <div className={css.panelHead}>
          <div className={layout.between}>
            <h2 id="qualif-titre" className={css.h2}>
              Qualifier l&apos;appel
            </h2>
            {noKey ? (
              <Badge label="Code gardé dans Legarec" tone={outcome ? 'success' : 'neutral'} />
            ) : (
              <Badge label={outcome ? `Code 3CX : ${TCX_CODES[outcome.code]}` : 'À qualifier'} tone={outcome ? 'success' : 'warning'} />
            )}
          </div>
          {acw && (
            <div role="status" className={layout.muted}>
              Post-appel 3CX · {acw} · vous ne recevez pas d&apos;appel tant que la fiche n&apos;est pas enregistrée
            </div>
          )}
        </div>
        <div className={css.panelBody} tabIndex={0} role="group" aria-label="Fiche de qualification">
          {demo && (
            <Alerte
              tone="neutral"
              compact
              icon="clock"
              title="Transcription et résumé : après l’appel"
              text="3CX dépose la transcription avec l’enregistrement, quelques minutes après la fin de l’appel. L’assistant IA proposera alors un résumé, à valider dans « Appels enregistrés »."
            />
          )}
          {!noKey && aiMode === 'paused' && (
            <SuggestionIA title="Assistant IA · en attente du consentement" note="Proposé par l’IA, à vérifier. Rien n’est enregistré sans votre validation.">
              <p className={layout.body}>Rien n’est enregistré ni transcrit tant que l’annonce de l’enregistrement n’a pas été faite au débiteur.</p>
              <Bouton variant="secondary" size="sm" label="L’annonce a été faite" onPress={onAnnounce} />
            </SuggestionIA>
          )}
          {!noKey && aiMode === 'ready' && (
            <SuggestionIA title="Assistant IA · après l’appel" note="Proposé par l’IA, à vérifier. Rien n’est enregistré sans votre validation.">
              <p className={layout.body}>L’assistant peut transcrire l’enregistrement de l’appel et vous proposer la fiche.</p>
              <Bouton variant="ai" size="sm" icon="sparkle" label="Résumer" onPress={onSummarize} />
            </SuggestionIA>
          )}
          {!noKey && aiMode === 'preparing' && (
            <SuggestionIA title="Assistant IA · après l’appel" note="Proposé par l’IA, à vérifier. Rien n’est enregistré sans votre validation.">
              <p className={layout.body} role="status">
                Transcription et résumé de l’appel en préparation…
              </p>
            </SuggestionIA>
          )}
          {!noKey && aiMode === 'failed' && (
            <SuggestionIA title="Assistant IA · après l’appel" note="Proposé par l’IA, à vérifier. Rien n’est enregistré sans votre validation.">
              <p className={layout.body} role="status">
                Le résumé de l’appel n’a pas pu être préparé. Qualifiez l’appel vous-même.
              </p>
            </SuggestionIA>
          )}
          {!noKey && ai && aiMode === 'post' && (
            <SuggestionIA
              title="Assistant IA · résumé de l’appel"
              facts={ai.facts}
              status={state.ai}
              applyLabel="Appliquer à la fiche"
              appliedText="Suggestion appliquée : vérifiez le résultat, le montant et les notes avant d’enregistrer."
              ignoredText="Suggestion ignorée. Qualifiez l’appel manuellement."
              note="Proposé par l’IA, à vérifier. Rien n’est enregistré sans votre validation."
              onApply={apply}
              onIgnore={() => {
                dispatch({ type: 'ai', status: 'ignored' });
                void change(`/calls/${target.caseId}/ai-decision`, { body: { decision: 'IGNORED' } });
              }}
              onUndo={() => {
                if (previous) {
                  setNotes(previous.notes);
                  setPromise(previous.promise);
                  setPromiseDate(previous.promiseDate);
                  setInvoices(previous.invoices);
                  dispatch({ type: 'outcome', outcome: previous.outcome });
                }
                dispatch({ type: 'ai', status: 'proposed' });
              }}
            >
              <p className={layout.body}>{ai.summary}</p>
              <ol aria-label="Transcription de l’appel" className={css.lines}>
                {ai.lines.map((line) => (
                  <li key={line.text}>
                    <b>{line.who} :</b> {line.text}
                  </li>
                ))}
              </ol>
              <div className={layout.chips}>
                <span className={layout.hint}>Relevé :</span>
                {ai.chips.map((chip) => (
                  <Badge key={chip} label={chip} tone="violet" variant="outline" />
                ))}
              </div>
            </SuggestionIA>
          )}
          <div className={css.ask}>
            <Champ
              label="1. Interlocuteur"
              type="select"
              value={who}
              options={[
                { value: 'main', label: `${fullName(target.contact)} · ${target.role}` },
                { value: 'other', label: "Autre personne de l'entreprise" },
                { value: 'desk', label: 'Standard / accueil' },
                { value: 'none', label: 'Personne non identifiée' },
              ]}
              onChange={setWho}
            />
            {who === 'other' && <Champ label="Nom de l'interlocuteur" value={otherName} placeholder="Nom et prénom" onChange={setOtherName} />}
            <fieldset ref={details} className={css.fieldset}>
              <legend>
                2. Résultat de l&apos;appel <span className={layout.hint}>· touches 1 à 8</span>
              </legend>
              <div className={css.outcomes}>
                {CALL_OUTCOMES.map((item, index) => (
                  <BoutonLibre key={item.code} aria-pressed={state.outcome === item.code} className={css.outcome} onClick={() => pick(index)}>
                    <kbd>{index + 1}</kbd>
                    <span>{item.button ?? item.label}</span>
                  </BoutonLibre>
                ))}
              </div>
            </fieldset>
          </div>
          <div className={css.answer}>
            {split && (
              <Onglets
                label="Détail du résultat et notes"
                items={[
                  { label: outcome?.button ?? outcome?.label ?? '', selected: part === 'details', pick: () => setPart('details') },
                  // How and for which invoices: apart, so that a promise is read without scrolling.
                  ...(paid ? [{ label: 'Paiement', selected: part === 'payment', pick: () => setPart('payment') }] : []),
                  { label: paid ? 'Notes' : 'Notes et e-mail', selected: part === 'notes', pick: () => setPart('notes') },
                ]}
              />
            )}
            <div className={css.half} hidden={split && part === 'notes'}>
              {state.outcome === 'PROMISE_TO_PAY' && (
                <div className={css.box2}>
                  <div className={css.half} hidden={split && part !== 'details'}>
                    <div className={layout.form}>
                      <ChampNombre
                        label="Montant promis"
                        kind="amount"
                        min={0}
                        suffix="€"
                        value={promise}
                        error={tried && !amount ? 'Indiquez le montant promis.' : undefined}
                        onChange={setPromise}
                      />
                      <Champ label="Date de paiement" type="date" value={promiseDate} onChange={setPromiseDate} />
                    </div>
                    <div className={layout.chips}>
                      {first && (
                        <BoutonLibre className={layout.chip} onClick={() => setPromise(typedAmount(first.amount))}>
                          Facture <Identifiant value={first.number} /> · {formatCents(first.amount)}
                        </BoutonLibre>
                      )}
                      <BoutonLibre className={layout.chip} onClick={() => setPromise(typedAmount(Math.round(target.amount / 2)))}>
                        La moitié · {formatCents(Math.round(target.amount / 2))}
                      </BoutonLibre>
                      <BoutonLibre className={layout.chip} onClick={() => setPromise(typedAmount(target.amount))}>
                        Totalité · {formatCents(target.amount)}
                      </BoutonLibre>
                    </div>
                  </div>
                  <div className={css.half} hidden={split && part !== 'payment'}>
                    <Champ
                      label="Moyen de paiement"
                      type="select"
                      value={method}
                      options={[
                        { value: 'TRANSFER', label: 'Virement' },
                        { value: 'CHEQUE', label: 'Chèque' },
                      ]}
                      onChange={(value) => setMethod(value as 'TRANSFER' | 'CHEQUE')}
                    />
                    <div role="group" aria-label="Factures concernées" className={layout.tightStack}>
                      <span className={layout.muted}>Factures concernées</span>
                      {target.invoices.map((invoice) => (
                        <Case
                          key={invoice.number}
                          checked={invoices.includes(invoice.number)}
                          label={`${invoice.number} · échue le ${formatDate(invoice.due).slice(0, 5)} · ${formatCents(invoice.amount)}`}
                          identifiers={[invoice.number]}
                          onToggle={(on) => setInvoices(on ? [...invoices, invoice.number] : invoices.filter((item) => item !== invoice.number))}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {state.outcome === 'PAYMENT_PLAN' && (
                <div className={css.box2}>
                  <Champ label="Mensualités souhaitées" type="select" value={months} options={['3', '6', '8', '12']} onChange={setMonths} />
                  <span>
                    {months} mensualités de {formatCents(plan)} pour {formatCents(target.amount)}
                  </span>
                  <span className={Number(months) > target.planMonths ? layout.danger : layout.success}>
                    {Number(months) > target.planMonths
                      ? `Plus de ${target.planMonths} mois : validation d’un responsable puis accord du créancier.`
                      : 'Dans la limite autorisée : envoi direct au débiteur.'}
                  </span>
                </div>
              )}
              {state.outcome === 'CALLBACK' && (
                <div className={css.box2}>
                  <div className={layout.chips}>
                    {RECALLS.map(([id, label]) => (
                      <BoutonLibre key={id} className={layout.chip} aria-pressed={recall === id} onClick={() => setRecall(id)}>
                        {label}
                      </BoutonLibre>
                    ))}
                  </div>
                  <span>
                    {/* « Autre date » plans nothing: the date is chosen in the agenda. */}
                    Rappel prévu : <strong>{recallText}</strong>
                    {recall !== 'custom' && <> · ajouté à votre file et à l&apos;agenda</>}
                  </span>
                </div>
              )}
              {state.outcome === 'DISPUTE' && (
                <div className={css.box2}>
                  <Champ label="Motif de la contestation" type="select" value={reason} options={[...CALL_DISPUTE_REASONS]} onChange={setReason} />
                  <Case label="Suspendre les relances automatiques le temps de l'analyse" checked={suspend} onToggle={setSuspend} />
                  <Case
                    label="Demander l'avis du créancier dans son espace"
                    checked={asking}
                    disabled={accounts === 0}
                    description={accounts === 0 ? 'Aucun compte actif dans l’espace de ce créancier : personne ne pourrait lire la demande.' : undefined}
                    onToggle={setAskCreditor}
                  />
                </div>
              )}
              {state.outcome === 'ALREADY_PAID' && (
                <div className={css.box2}>
                  <div className={layout.form}>
                    <Champ label="Payé le" type="date" value={paidOn} onChange={setPaidOn} />
                    <Champ
                      label="Référence du paiement"
                      value={paymentReference}
                      placeholder="N° de virement, chèque…"
                      error={tried && !paymentReference.trim() ? 'Indiquez la référence.' : undefined}
                      onChange={setPaymentReference}
                    />
                  </div>
                </div>
              )}
              {state.outcome === 'ABSENT' && (
                <div className={css.box2}>
                  <Case label="Message vocal laissé (sans mention du montant ni de la dette)" checked={voicemail} onToggle={setVoicemail} />
                  <Case label="Envoyer un SMS avec le lien de l’espace paiement au mobile" checked={smsLink} onToggle={setSmsLink} />
                </div>
              )}
              {state.outcome === 'WRONG_NUMBER' && (
                <Alerte
                  tone="neutral"
                  compact
                  text="Marquez le numéro appelé comme invalide dans « Coordonnées du débiteur ». Saisissez le bon numéro s'il vous a été donné, ou choisissez un autre numéro du débiteur."
                />
              )}
            </div>
            <div className={css.half} hidden={split && part !== 'notes'}>
              <Champ label="Notes d'appel" type="textarea" rows={{ all: 3, aside: 4, tabs: 2 }[place]} value={notes} onChange={setNotes} />
              <Case
                label={
                  state.outcome === 'PROMISE_TO_PAY'
                    ? 'Envoyer l’e-mail de confirmation de promesse avec le lien de l’espace paiement'
                    : 'Envoyer un récapitulatif de l’échange par e-mail'
                }
                checked={recapping}
                disabled={!!recapBlocked}
                description={recapBlocked ?? (recapTo ? `Depuis votre boîte e-mail, à ${emailText(recapTo)}, après confirmation.` : undefined)}
                onToggle={setRecap}
              />
              {!noKey && aiMode === 'waiting' && place !== 'all' && (
                <span className={css.ai}>
                  <Icone icon="sparkle" size={14} />
                  <span>Une fois l’appel terminé, « Résumer » demande sa transcription et son résumé à l’assistant.</span>
                </span>
              )}
              {!noKey && aiMode === 'waiting' && place === 'all' && (
                <SuggestionIA title="Assistant IA · après l’appel" note="Proposé par l’IA, à vérifier. Rien n’est enregistré sans votre validation.">
                  <p className={layout.body}>Une fois l’appel terminé, « Résumer » demande sa transcription et son résumé à l’assistant.</p>
                </SuggestionIA>
              )}
            </div>
          </div>
        </div>
        <div className={css.panelFoot}>
          {/* What follows, always in view above the button that saves (26/12/2026). */}
          <p className={css.next}>
            <strong>Prochaine action :</strong>{' '}
            {state.outcome ? next[state.outcome] : 'choisissez un résultat (touches 1 à 8) pour afficher l’action suivante.'}
          </p>
          {tried && errors.length > 0 && <Alerte tone="danger" compact title="À compléter avant d'enregistrer :" text={errors.join(' · ')} />}
          {failed && <Alerte tone="danger" compact text="La fiche n’a pas été enregistrée. Vos saisies sont conservées : réessayez." />}
          {refusal && (
            <Alerte
              tone="danger"
              compact
              text={`La fiche n’a pas été enregistrée : ${refusal}. Vos saisies sont conservées : vérifiez-les, puis enregistrez de nouveau.`}
            />
          )}
          {/* Short of height, the sheet itself says it: the result, the person, the code. */}
          {outcome && place === 'all' && (
            <span className={layout.hint}>
              Récapitulatif : {outcome.label.toLowerCase()} · {shownContact} · durée {clock(state.secs)}
              {noKey
                ? ` (chronomètre Legarec${demo ? ', remplacée par la durée de l’enregistrement à son arrivée' : ''})`
                : ` · code 3CX ${TCX_CODES[outcome.code]}`}
            </span>
          )}
          <Bouton size="lg" full label="Enregistrer et appel suivant" kbd="Ctrl Entrée" loading={saving} onPress={() => void save()} />
        </div>
      </section>
      {/* A part of the sheet, in its own card: under the script, or under the sheet on a small screen. */}
      <Coordinates target={target} onEditing={setEditing} onDial={onDial} openPhone={state.outcome === 'WRONG_NUMBER'} hidden={coordinatesHidden} />
    </>
  );
}
