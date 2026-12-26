import { CALL_OUTCOMES, caseLabel, companyName, fullName, phoneText, type CallOutcome, type CallQualification } from '@legarec/contracts';
import { api } from '@legarec/platform';
import { Bouton, TexteIdentifiants } from '@legarec/ui';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { z } from 'zod';
import { useCall } from '../frame/about';
import { native, type Call } from '../native/bridge';
import { CallSheet, emptySheet } from './CallSheet';
import css from './CallWindow.module.css';
import { useFit } from './fit';

/** The results that need nothing more: saved from here, once the announcement is confirmed. The others are detailed first (CallSheet). */
const ALONE: readonly CallOutcome[] = ['ABSENT', 'NO_ANSWER', 'WRONG_NUMBER'];
/** Nobody answered a call placed from here: there was no one to announce the recording to. */
const UNANSWERED: readonly CallOutcome[] = ['ABSENT', 'NO_ANSWER'];
const two = (value: number) => String(value).padStart(2, '0');
const post = (path: string, body?: unknown) => api(z.undefined(), path, { method: 'POST', body });

/** The window of a call, above every other one (mock-up): it rings, then the time of the call, then its result. */
export function CallWindow() {
  const call = useCall();
  const box = useFit<HTMLDivElement>();
  return (
    <div ref={box}>
      {call && (call.caseId ? <Ringing key={`${call.source ?? 'pbx'}-${call.caseId}-${call.phone}`} call={call} /> : <Stranger call={call} />)}
    </div>
  );
}

/** A number that no case has, among those this person reads: it is looked for, or left. */
function Stranger({ call }: { call: Call }) {
  const search = () => {
    native.endCall();
    native.search();
  };
  return (
    <div data-dark role="alertdialog" aria-labelledby="appel" className={css.root}>
      <div className={css.head}>
        <span className={css.kind}>
          <span aria-hidden className={css.dot} />
          Appel entrant
        </span>
      </div>
      <div className={css.who}>
        <strong id="appel">{phoneText(call.phone)}</strong>
        <span>Aucun dossier ne porte ce numéro.</span>
      </div>
      <div className={css.pair}>
        <Bouton full variant="dark" label="Rechercher" onPress={search} />
        <Bouton full variant="dark" label="Fermer" onPress={native.endCall} />
      </div>
    </div>
  );
}

function Ringing({ call }: { call: Call }) {
  // Placed from here, or told by the extension: answered and ended in 3CX, whose licence gives no API (26/12/2026).
  const { source = 'pbx' } = call;
  const [step, setStep] = useState<'ringing' | 'talking' | 'result'>(source === 'placed' ? 'talking' : 'ringing');
  const [seconds, setSeconds] = useState(0);
  const [announced, setAnnounced] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // Its keys answer at once, without a click in the window first.
  useEffect(() => {
    if (step === 'result' && !outcome) box.current?.focus();
  }, [step, outcome]);
  useEffect(() => {
    if (step !== 'talking') return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(timer);
  }, [step]);
  const answer = () => {
    setStep('talking');
    void native.takeCall(true).catch(() => setFailed('Décrochez aussi sur votre poste : Legarec n’a pas pu prévenir le 3CX.'));
  };
  const openCase = () => native.openPage(`/debiteurs/${call.caseId}`);
  const follow = () => {
    setStep('talking');
    openCase();
    void native.takeCall(true).catch(() => setFailed('L’appel n’a pas pu être noté dans le dossier. Son résultat pourra l’être.'));
  };
  const hangUp = () => {
    setStep('result');
    setFailed(null);
    void post(`/calls/${call.caseId}/hangup`).catch(() =>
      setFailed(
        source === 'pbx'
          ? 'Raccrochez aussi sur votre poste : Legarec n’a pas pu prévenir le 3CX.'
          : 'La fin de l’appel n’a pas pu être notée. Son résultat pourra l’être.',
      ),
    );
  };
  const save = async (sheet: CallQualification) => {
    setFailed(null);
    try {
      await post(`/calls/${call.caseId}/qualification`, sheet);
      native.endCall();
    } catch {
      setFailed('Le résultat n’a pas été enregistré. Réessayez, ou notez-le dans le dossier.');
    }
  };
  const blocked = (code: CallOutcome) => ALONE.includes(code) && !announced && !(source === 'placed' && UNANSWERED.includes(code));
  const pick = (code: CallOutcome) => (ALONE.includes(code) ? void save(emptySheet(code, call, announced)) : setOutcome(code));
  // The keys of the page « Appels »: 1 to 8, but while something is typed.
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (step !== 'result' || outcome || event.ctrlKey || event.metaKey || event.altKey) return;
    const code = CALL_OUTCOMES[Number(event.key) - 1]?.code;
    if (code && !blocked(code)) pick(code);
  };
  return (
    <div
      ref={box}
      tabIndex={-1}
      // The call is over: a sheet to fill in, on the light ground of every other one.
      {...(step === 'result' ? { 'data-light': '' } : { 'data-dark': '' })}
      role="alertdialog"
      aria-labelledby="appel"
      className={css.root}
      onKeyDown={onKey}
    >
      <div className={css.head}>
        <span className={css.kind}>
          <span aria-hidden className={css.dot} />
          {step === 'ringing' ? 'Appel entrant' : step === 'talking' ? (source === 'placed' ? 'Appel sortant' : 'En communication') : 'Résultat de l’appel'}
        </span>
        {step !== 'ringing' && (
          <span className={css.clock}>
            {two(Math.floor(seconds / 60))}:{two(seconds % 60)}
          </span>
        )}
      </div>
      <div className={css.who}>
        <strong id="appel">{companyName(call.company)}</strong>
        <span>
          {fullName(call.name)} · {phoneText(call.phone)}
        </span>
        <span className={css.muted}>
          <TexteIdentifiants text={caseLabel(call.siret, call.reference)} /> · {companyName(call.creditor)}
        </span>
        {step === 'ringing' && call.last && <span className={css.muted}>{call.last}</span>}
      </div>
      {step === 'ringing' && source === 'extension' && (
        <>
          <p className={css.hint}>Décrochez dans 3CX, puis ouvrez le dossier ici.</p>
          <div className={css.pair}>
            <Bouton full variant="success" label="Ouvrir le dossier" onPress={follow} />
            <Bouton full variant="dark" label="Ignorer" onPress={native.endCall} />
          </div>
        </>
      )}
      {step === 'ringing' && source === 'pbx' && (
        <div className={css.pair}>
          <Bouton full variant="success" label="Décrocher" onPress={answer} />
          <Bouton full variant="danger" label="Refuser" onPress={() => void native.takeCall(false).catch(() => undefined)} />
        </div>
      )}
      {step !== 'ringing' && (
        <label className={css.announce}>
          <input type="checkbox" checked={announced} onChange={(event) => setAnnounced(event.target.checked)} />
          Annonce de l’enregistrement faite au débiteur (obligatoire)
        </label>
      )}
      {step === 'talking' && (
        <div className={css.pair}>
          <Bouton full size="sm" variant="dark" label="Ouvrir le dossier" onPress={openCase} />
          <Bouton full size="sm" variant="danger" label={source === 'pbx' ? 'Raccrocher' : 'Appel terminé'} onPress={hangUp} />
        </div>
      )}
      {step === 'result' && !outcome && (
        <>
          <div className={css.pair}>
            {CALL_OUTCOMES.map(({ code, label, button }, index) => (
              <Bouton
                key={code}
                full
                size="sm"
                variant="secondary"
                label={button ?? label}
                kbd={String(index + 1)}
                disabled={blocked(code)}
                onPress={() => pick(code)}
              />
            ))}
          </div>
          <Bouton
            full
            size="sm"
            variant="ghost"
            label="Noter dans le dossier"
            onPress={() => {
              openCase();
              native.endCall();
            }}
          />
        </>
      )}
      {step === 'result' && outcome && (
        <CallSheet key={outcome} call={call} outcome={outcome} announced={announced} onSave={save} onBack={() => setOutcome(null)} />
      )}
      {failed && (
        <p role="alert" className={css.failed}>
          {failed}
        </p>
      )}
    </div>
  );
}
