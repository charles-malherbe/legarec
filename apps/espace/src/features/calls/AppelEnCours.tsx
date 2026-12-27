import { caseLabel, companyName, formatCents, fullName, phoneText, type CallTarget, type callsData, type Coordinate } from '@legarec/contracts';
import { Alerte, Badge, Bouton, CaseSeule, Onglets, Progression, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState, type Dispatch } from 'react';
import { Link } from 'react-router';
import type { z } from 'zod';
import { clock, PREVIEW_SECONDS, type CallEvent, type CallState } from './callMachine';
import css from './Calls.module.css';

/** Where the call stands, in one word: the badge beside the time. */
function stage({ inCall, hold, secs }: CallState, noKey: boolean) {
  if (inCall) return noKey ? 'Appel en cours' : hold ? 'En attente' : 'En communication';
  if (secs > 0) return noKey ? 'Appel terminé' : 'Post-appel';
  return 'Prêt à appeler';
}

/**
 * The call itself, on one bar over its sheet and its script (27/12/2026): who, how much, for how long, and the buttons
 * of the call, in view while the sheet is filled.
 */
export function AppelEnCours({
  data,
  target,
  phone,
  state,
  dispatch,
  noKey,
  ownIncomingCall,
  short,
  transferOpen,
  onTransferOpen,
  onToggleCall,
  onCallNow,
  onSkip,
  onNoAnswer,
  onRetry,
}: {
  data: z.infer<typeof callsData>;
  target: CallTarget;
  phone: Coordinate | undefined;
  state: CallState;
  dispatch: Dispatch<CallEvent>;
  /** 3CX without an API key: the call is held in its application, Legarec times it. */
  noKey: boolean;
  ownIncomingCall?: boolean;
  /** A small window: mute, hold and transfer by their icons, so that the bar keeps two lines. */
  short: boolean;
  transferOpen: boolean;
  onTransferOpen: (open: boolean) => void;
  onToggleCall: () => void;
  onCallNow: () => void;
  onSkip: () => void;
  onNoAnswer: () => void;
  onRetry: () => void;
}) {
  const [licence, setLicence] = useState(false);
  const [mode, setMode] = useState<'announced' | 'direct'>('announced');
  const down = data.tcx === 'DOWN';
  const { inCall, hold, transfer } = state;
  return (
    <section aria-label="Appel en cours" className={`${layout.card} ${css.call}`} data-live={inCall || undefined}>
      {state.preview !== null && (
        <div role="status" className={css.box}>
          <strong>Composition prévisualisée · 3CX</strong>
          <span>
            {companyName(target.debtor)} · composition dans {state.preview} s{state.previewPaused && ' (en pause)'}
          </span>
          <Progression value={((PREVIEW_SECONDS - state.preview) / PREVIEW_SECONDS) * 100} label="Temps avant la composition" />
          <span className={layout.chips}>
            <Bouton label="Appeler maintenant" icon="phone" variant="success" size="sm" onPress={onCallNow} />
            <Bouton label="Passer ce débiteur" variant="secondary" size="sm" onPress={onSkip} />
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
        <div className={css.identity}>
          <strong className={css.name}>{companyName(target.debtor)}</strong>
          <span>
            {fullName(target.contact)} · <span className={css.number}>{phone ? phoneText(phone.value) : 'aucun numéro valide'}</span>
          </span>
        </div>
        <dl className={css.facts}>
          <div>
            <dt>Montant dû</dt>
            <dd>{formatCents(target.amount)}</dd>
          </div>
          <div>
            <dt>Retard max.</dt>
            <dd>{target.daysLate} j</dd>
          </div>
          <div>
            <dt>Créancier</dt>
            <dd>{companyName(target.creditor)}</dd>
          </div>
          <div>
            <dt>Dossier</dt>
            <dd>
              <Link to={`/debiteurs/${target.caseId}`} className={layout.link}>
                <TexteIdentifiants text={caseLabel(target.siret, target.reference)} />
              </Link>
            </dd>
          </div>
        </dl>
        <div className={css.live}>
          <span className={css.timer} role="timer">
            {clock(state.secs)}
          </span>
          <span className={css.stage}>
            <span role="status">
              <Badge label={stage(state, noKey)} tone={inCall ? (hold ? 'warning' : 'success') : 'neutral'} size="md" />
            </span>
            {noKey && <span className={layout.hint}>chronomètre Legarec</span>}
          </span>
        </div>
        <div className={css.controls}>
          {!noKey && inCall && (
            <>
              <Bouton
                variant="secondary"
                size="lg"
                icon="mic-off"
                iconOnly={short}
                label={state.muted ? 'Micro coupé' : 'Muet'}
                title="Raccourci : M"
                pressed={state.muted}
                onPress={() => dispatch({ type: 'mute' })}
              />
              <Bouton
                variant="secondary"
                size="lg"
                icon="pause"
                iconOnly={short}
                label={hold ? 'Reprendre' : 'Attente'}
                title="Raccourci : A"
                pressed={hold}
                onPress={() => dispatch({ type: 'hold' })}
              />
              <Bouton
                variant="secondary"
                size="lg"
                icon="transfer"
                iconOnly={short}
                label="Transférer"
                title="Raccourci : T"
                expanded={transferOpen}
                onPress={() => onTransferOpen(!transferOpen)}
              />
            </>
          )}
          {noKey && inCall && <Bouton variant="secondary" size="lg" label="Pas de réponse" onPress={onNoAnswer} />}
          <Bouton
            variant={inCall ? 'danger' : 'success'}
            size="lg"
            icon={inCall ? 'phone-off' : 'phone'}
            label={inCall ? (noKey ? 'Appel terminé' : 'Raccrocher') : 'Appeler'}
            title="Raccourci : H"
            disabled={!inCall && (down || !phone)}
            onPress={onToggleCall}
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
      {!noKey && inCall && hold && !transfer?.pending && (
        <div role="status" className={css.box}>
          <strong>Débiteur en attente · {clock(state.holdSecs)}</strong>
          <span>Musique d’attente 3CX · au-delà de 1 min, reprenez ou prévenez le débiteur</span>
          <span>
            <Bouton label="Reprendre l’appel" icon="play" variant="success" kbd="A" onPress={() => dispatch({ type: 'hold' })} />
          </span>
        </div>
      )}
      {!noKey && transferOpen && inCall && (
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
          <div className={css.colleagues}>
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
                  onTransferOpen(false);
                }}
              />
            ))}
          </div>
        </div>
      )}
      {!noKey && transfer && (
        <div role="status" className={css.box}>
          <span>
            {transfer.pending
              ? `Transfert annoncé vers ${transfer.to} : présentez le dossier, le débiteur est en attente.`
              : `Débiteur transféré vers ${transfer.to}. Complétez la fiche.`}
          </span>
          {transfer.pending && (
            <span className={layout.chips}>
              <Bouton label="Finaliser le transfert" variant="success" size="sm" onPress={() => dispatch({ type: 'transferFinish' })} />
              <Bouton label="Reprendre le débiteur" variant="secondary" size="sm" onPress={() => dispatch({ type: 'transferCancel' })} />
            </span>
          )}
        </div>
      )}
      {/* The rule of the recording, and the way the call leaves: one quiet line under the bar. */}
      <div className={css.callFoot}>
        <label className={css.announce}>
          <CaseSeule checked={state.announced} onToggle={() => dispatch({ type: 'announce' })} />
          <span>
            Annonce de l’enregistrement faite au débiteur <span className={layout.muted}>· obligatoire</span>
          </span>
        </label>
        {(noKey || !short) && (
          <span className={`${layout.hint} ${css.way}`}>
            {noKey ? (inCall ? 'Lancé dans l’application 3CX' : 'Par l’application 3CX') : 'Via 3CX'} · poste {data.extension ?? '—'} · présentation {data.line}
            {noKey && <Bouton variant="link" size="sm" label="En savoir plus" expanded={licence} onPress={() => setLicence(!licence)} />}
          </span>
        )}
      </div>
      {noKey && licence && (
        <Alerte
          tone="info"
          compact
          title={data.demo ? 'Licence 3CX 4 postes, sans clé API' : 'Licence 3CX 4 postes, sans clé d’API'}
          text={
            data.demo
              ? 'L’appel part de l’application 3CX de votre poste ; muet, attente et transfert s’y font aussi. Legarec chronomètre l’appel et garde votre fiche ; l’enregistrement et sa transcription arrivent du serveur FTP quelques minutes après, rattachés au dossier par poste, numéro et heure, et sont conservés 6 mois.'
              : `L’appel part de l’application 3CX de votre poste ; muet, attente et transfert s’y font aussi. Legarec chronomètre l’appel et garde votre fiche, mais ne suit pas l’appel chez 3CX : ${ownIncomingCall ? '' : 'pas de fenêtre d’appel entrant, '}pas d’état des postes, pas de raccrochage depuis Legarec. L’enregistrement reste dans 3CX : il n’est ni cherché ni écouté depuis Legarec.${ownIncomingCall ? ' Pour voir le dossier de celui qui appelle, cliquez sur « 3CX » en bas de la fenêtre.' : ''}`
          }
        />
      )}
    </section>
  );
}
