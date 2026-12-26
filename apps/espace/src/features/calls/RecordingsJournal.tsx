import { companyName, fullName, handlesAsManager, phoneText, type CallTarget, directs, caseLabel } from '@legarec/contracts';
import { Alerte, Badge, Bouton, Champ, Information, SuggestionIA, Tableau, Toolbar, useToast, TexteIdentifiants, BoutonLibre } from '@legarec/ui';
import { useEffect, useRef, useState } from 'react';
import layout from '@legarec/ui/layout.module.css';
import { useCurrentUser } from '../../app/session';
import { matches } from '../../shared/listState';
import { clock } from './callMachine';
import css from './Calls.module.css';
import { LecteurAppel } from './LecteurAppel';
import { DEMO_EXTENSIONS, type DemoRecording, type DemoSheet } from './demo';

const FILTERS = [
  ['all', 'Tous', () => true],
  ['unattached', 'À rattacher', (item: DemoRecording) => !item.caseId],
  ['nosheet', 'Sans fiche d’appel', (item: DemoRecording) => !!item.caseId && !item.sheet],
] as const;
const PERIODS = [
  ['day', 'Aujourd’hui', 1],
  ['week', '7 jours', 7],
  ['month', '30 jours', 30],
] as const;
/** « Camille LAURENT », but « Accueil » as it is: an extension may be a desk rather than a person. */
const personName = (name: string) => (name.includes(' ') ? fullName(name) : name);
const extensionName = (extension: string) => personName(DEMO_EXTENSIONS.find((item) => item.extension === extension)?.name ?? '');
/** Nothing for today, which the page is about; « hier », « il y a 3 jours » otherwise. */
const dayOf = (item: DemoRecording) => (item.daysAgo === 0 ? '' : item.daysAgo === 1 ? 'hier' : `il y a ${item.daysAgo} jours`);
const digits = (value: string) => value.replace(/\D/gu, '');
/** « 20 min », « 1 h 52 »: the total length of the recordings, as the mock-up writes it. */
export const totalLength = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
};
/** What the assistant read in the transcription, as the sheet takes it. */
const SHEET_OF_CHIP: Record<string, NonNullable<DemoSheet>> = {
  'Promesse 18 600 €': { label: 'Promesse', tone: 'success' },
  'Demande d’échéancier': { label: 'Échéancier', tone: 'warning' },
  'Déjà payé': { label: 'Déjà payé', tone: 'success' },
  'Rappel lundi': { label: 'Rappel', tone: 'info' },
};

interface Props {
  recordings: DemoRecording[];
  onChange: (recordings: DemoRecording[]) => void;
  /** The cases of the demonstration, to name the debtor of a recording and to attach one. */
  targets: CallTarget[];
  /** « Qualifier »: the sheet of a call recorded without one, filled in the queue. */
  onQualify: (caseId: string) => void;
}

/**
 * « Appels enregistrés » of the page Appels, in the demonstration (mock-up of 13/12/2026, 3CX without an API key): the
 * recordings and transcriptions 3CX drops on ftp.legarec.fr, attached to a case by extension, number and time, otherwise
 * « À rattacher ». Examples only: nothing is read on the server, nothing is listened to, nothing is written (question 463).
 */
export function RecordingsJournal({ recordings, onChange, targets, onQualify }: Props) {
  const user = useCurrentUser();
  const toast = useToast();
  // Listening and reading, the Director and the Responsable du recouvrement (questions 385 and 396; question 464).
  const listens = directs(user.role) || handlesAsManager(user);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [extension, setExtension] = useState('all');
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>('day');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(recordings[0]?.id ?? '');
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [rate, setRate] = useState(1);
  /** The case chosen for each recording to attach, before « Rattacher ». */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [suggestion, setSuggestion] = useState<Record<string, 'proposed' | 'applied' | 'ignored'>>({});
  const aside = useRef<HTMLHeadingElement>(null);
  const caseOf = (item: DemoRecording) => targets.find((target) => target.caseId === item.caseId) ?? null;
  const days = PERIODS.find(([id]) => id === period)?.[2] ?? 1;
  const inPeriod = recordings.filter((item) => item.daysAgo < days);
  const rows = inPeriod.filter((item) => {
    const target = caseOf(item);
    const test = FILTERS.find(([id]) => id === filter)?.[2] ?? (() => true);
    return (
      test(item) &&
      (extension === 'all' || item.extension === extension) &&
      matches(query, item.phone, phoneText(item.phone), target?.debtor ?? '', target?.reference ?? '', target?.siret ?? '', `poste ${item.extension}`)
    );
  });
  // Always a call of the list: once it left the filter (attached, qualified), the panel goes on with the first one left.
  const selected = rows.find((item) => item.id === selectedId) ?? rows[0];
  const target = selected ? caseOf(selected) : null;
  const rank = selected ? rows.indexOf(selected) : -1;
  // The player belongs to the call it was started on.
  const heard = selected?.id === selectedId;
  const isPlaying = playing && heard;
  /** The debtor who has that number, when only one does: proposed, never attached alone. */
  const knownBy = (item: DemoRecording) => {
    const found = targets.filter((entry) => entry.coordinates.some((line) => line.kind === 'PHONE' && digits(line.value) === digits(item.phone)));
    return found.length === 1 ? found[0]! : null;
  };
  const known = selected && !selected.caseId ? knownBy(selected) : null;
  const caseToAttach = selected ? (picked[selected.id] ?? known?.caseId ?? '') : '';

  // The player of the demonstration plays no sound: its time only goes on, as a recording would be heard.
  useEffect(() => {
    if (!isPlaying || !selected) return;
    const timer = setInterval(
      () =>
        setPosition((now) => {
          if (now + 1 >= selected.seconds) setPlaying(false);
          return Math.min(now + 1, selected.seconds);
        }),
      1000 / rate,
    );
    return () => clearInterval(timer);
  }, [isPlaying, selected, rate]);
  const choose = (id: string, focus = false) => {
    if (id !== selectedId) {
      setPlaying(false);
      setPosition(0);
    }
    setSelectedId(id);
    // On a narrow screen the call chosen is under the list: brought in sight, or the click would seem to do nothing.
    const box = aside.current?.getBoundingClientRect();
    if (focus || (box && box.top > window.innerHeight)) aside.current?.focus();
  };
  const listen = (id: string) => {
    choose(id);
    setPlaying((now) => (id === selectedId ? !now : true));
  };
  const attach = (item: DemoRecording, caseId: string) => {
    const before = recordings;
    const chosen = targets.find((entry) => entry.caseId === caseId);
    if (!chosen) return;
    onChange(recordings.map((entry) => (entry.id === item.id ? { ...entry, caseId } : entry)));
    toast({
      message: `Enregistrement de ${item.time} rattaché à ${companyName(chosen.debtor)} (démonstration : rien n’est enregistré).`,
      undo: () => onChange(before),
    });
  };
  const decide = (item: DemoRecording, status: 'applied' | 'ignored') => {
    setSuggestion((now) => ({ ...now, [item.id]: status }));
    if (status !== 'applied' || item.sheet) return;
    const sheet = item.chips.map((chip) => SHEET_OF_CHIP[chip]).find((entry) => !!entry);
    if (sheet) onChange(recordings.map((entry) => (entry.id === item.id ? { ...entry, sheet } : entry)));
  };
  const attachedTo = (item: DemoRecording) => {
    const found = caseOf(item);
    return found ? `${companyName(found.debtor)}, ${caseLabel(found.siret, found.reference)}` : 'à rattacher';
  };

  return (
    <>
      <Toolbar
        label="Filtrer les appels enregistrés"
        tabsLabel="Appels enregistrés"
        placeholder="Débiteur, numéro, dossier…"
        digitKeys={false}
        query={query}
        onQuery={setQuery}
        tabs={FILTERS.map(([id, label, check]) => ({
          label,
          count: inPeriod.filter(check).length,
          selected: id === filter,
          pick: () => setFilter(id),
        }))}
        filters={[
          {
            label: 'Poste',
            value: extension,
            options: [
              { value: 'all', label: 'Tous les postes' },
              ...DEMO_EXTENSIONS.map((item) => ({ value: item.extension, label: `${item.extension} · ${personName(item.name)}` })),
            ],
            onChange: setExtension,
          },
          {
            label: 'Période',
            value: period,
            options: PERIODS.map(([value, label]) => ({ value, label })),
            onChange: (value) => setPeriod(value as (typeof PERIODS)[number][0]),
          },
        ]}
      />
      <div className={css.journal}>
        <section aria-label="Liste des appels enregistrés" className={layout.card}>
          <Tableau
            caption="Appels enregistrés"
            hideCaption
            tight
            bordered={false}
            narrowCards="medium"
            sticky={false}
            rows={rows}
            rowId={(row) => row.id}
            activeRowId={selected?.id}
            opens="time"
            rowLabel={(row) => `Appel de ${row.time} · poste ${row.extension}`}
            state={
              rows.length === 0
                ? { kind: query ? 'noresult' : 'empty', title: 'Aucun appel enregistré', text: 'Aucun enregistrement dans ce filtre.' }
                : undefined
            }
            columns={[
              {
                key: 'time',
                label: 'Heure',
                render: (row) => (
                  <BoutonLibre className={css.pick} aria-pressed={row.id === selected?.id} onClick={() => choose(row.id)}>
                    <strong>{row.time}</strong>
                    <span className={layout.hint}>{[row.direction === 'OUT' ? 'sortant' : 'entrant', dayOf(row)].filter(Boolean).join(' · ')}</span>
                  </BoutonLibre>
                ),
              },
              { key: 'extension', label: 'Poste', value: (row) => ({ text: `Poste ${row.extension}`, sub: extensionName(row.extension) }) },
              {
                key: 'case',
                label: 'Dossier et numéro',
                render: (row) => {
                  const found = caseOf(row);
                  return found ? (
                    <span className={layout.text}>
                      <strong>{companyName(found.debtor)}</strong>
                      <span className={layout.hint}>
                        <TexteIdentifiants text={caseLabel(found.siret, found.reference)} />
                      </span>
                      <span className={`${layout.hint} ${css.number}`}>{phoneText(row.phone)}</span>
                    </span>
                  ) : (
                    <span className={layout.tightStack}>
                      <strong className={layout.warning}>À rattacher</strong>
                      <span className={`${layout.hint} ${css.number}`}>{phoneText(row.phone)}</span>
                      <Bouton
                        variant="secondary"
                        size="xs"
                        label="Rattacher"
                        ariaLabel={`Rattacher l’appel de ${row.time}`}
                        layout={{ alignSelf: 'flex-start' }}
                        onPress={() => choose(row.id, true)}
                      />
                    </span>
                  );
                },
              },
              {
                key: 'recording',
                label: 'Enregistrement',
                render: (row) => (
                  <span className={layout.tightStack}>
                    {listens && (
                      <Bouton
                        variant="secondary"
                        size="xs"
                        icon={isPlaying && selected?.id === row.id ? 'pause' : 'play'}
                        label={isPlaying && selected?.id === row.id ? 'Pause' : 'Écouter'}
                        ariaLabel={`${isPlaying && selected?.id === row.id ? 'Pause' : 'Écouter'} : appel de ${row.time}, ${attachedTo(row)}`}
                        pressed={isPlaying && selected?.id === row.id}
                        layout={{ alignSelf: 'flex-start' }}
                        onPress={() => listen(row.id)}
                      />
                    )}
                    <span className={layout.hint}>
                      {clock(row.seconds)}
                      {row.transcript === 'READY' && ' · transcrit'}
                      {row.transcript === 'PENDING' && ' · transcription en attente'}
                      {row.transcript === 'TOO_SHORT' && ' · trop court pour une transcription'}
                    </span>
                  </span>
                ),
              },
              {
                key: 'sheet',
                label: 'Fiche d’appel',
                render: (row) =>
                  row.sheet ? (
                    <Badge label={row.sheet.label} tone={row.sheet.tone} />
                  ) : row.caseId ? (
                    <Bouton
                      variant="secondary"
                      size="xs"
                      label="Qualifier"
                      ariaLabel={`Qualifier l’appel de ${row.time}`}
                      onPress={() => onQualify(row.caseId!)}
                    />
                  ) : (
                    <span className={layout.hint}>Sans fiche</span>
                  ),
              },
            ]}
          />
        </section>
        {selected && (
          <aside aria-labelledby="appel-choisi" className={`${layout.card} ${css.chosen}`}>
            <div className={css.chosenHead}>
              <span className={layout.text}>
                <h2 id="appel-choisi" ref={aside} tabIndex={-1} className={css.h2}>
                  Appel de {selected.time} · poste {selected.extension}
                </h2>
                <strong className={target ? undefined : layout.warning}>{target ? companyName(target.debtor) : 'À rattacher'}</strong>
                <span className={layout.muted}>
                  {target && `${fullName(target.contact)} · `}
                  <span className={css.number}>{phoneText(selected.phone)}</span>
                </span>
                <span className={layout.hint}>
                  {[
                    selected.direction === 'OUT' ? 'Sortant' : 'Entrant',
                    extensionName(selected.extension),
                    clock(selected.seconds),
                    dayOf(selected),
                    target && caseLabel(target.siret, target.reference),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className={css.turn}>
                <Bouton
                  variant="secondary"
                  size="sm"
                  icon="chevron-left"
                  iconOnly
                  label="Appel précédent"
                  disabled={rank <= 0}
                  onPress={() => choose(rows[rank - 1]!.id)}
                />
                <Bouton
                  variant="secondary"
                  size="sm"
                  icon="chevron-right"
                  iconOnly
                  label="Appel suivant"
                  disabled={rank >= rows.length - 1}
                  onPress={() => choose(rows[rank + 1]!.id)}
                />
              </span>
            </div>
            {listens && (
              <LecteurAppel
                name={`appel de ${selected.time}, ${attachedTo(selected)}`}
                playing={isPlaying}
                position={heard ? position : 0}
                seconds={selected.seconds}
                rate={rate}
                onToggle={() => listen(selected.id)}
                onSeek={(to) => {
                  choose(selected.id);
                  setPosition(to);
                }}
                onRate={setRate}
              />
            )}
            {selected.caseId && (
              <div className={layout.between}>
                <span className={layout.muted}>Fiche d’appel</span>
                {selected.sheet ? (
                  <Badge label={selected.sheet.label} tone={selected.sheet.tone} />
                ) : (
                  <Bouton variant="secondary" size="sm" label="Qualifier cet appel" onPress={() => onQualify(selected.caseId!)} />
                )}
              </div>
            )}
            {!selected.caseId && (
              <div className={css.box2}>
                <Champ
                  label="Dossier à rattacher"
                  type="select"
                  value={caseToAttach}
                  help={known ? `Numéro connu : ${companyName(known.debtor)}. À vérifier avant de rattacher.` : 'Aucun débiteur n’a ce numéro.'}
                  options={[
                    { value: '', label: 'Choisir un dossier' },
                    ...targets.map((item) => ({ value: item.caseId, label: `${companyName(item.debtor)} · ${caseLabel(item.siret, item.reference)}` })),
                  ]}
                  onChange={(caseId) => setPicked((now) => ({ ...now, [selected.id]: caseId }))}
                />
                <Bouton variant="primary" size="sm" label="Rattacher" disabled={!caseToAttach} onPress={() => attach(selected, caseToAttach)} />
              </div>
            )}
            {listens && selected.transcript === 'READY' && (
              <div className={css.box2}>
                <strong>Transcription (3CX)</strong>
                <ol aria-label="Transcription de l’appel" className={css.talk}>
                  {selected.lines.map((line) => (
                    <li key={line.text} data-own={line.who === 'Vous' || undefined}>
                      <b>{line.who === 'Vous' || line.who === 'Interlocuteur' ? line.who : fullName(line.who)}</b>
                      <span>{line.text}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {selected.transcript === 'PENDING' && (
              <Alerte tone="neutral" compact text="Transcription en attente : 3CX la dépose avec l’enregistrement, quelques minutes après la fin de l’appel." />
            )}
            {selected.transcript === 'TOO_SHORT' && <Alerte tone="neutral" compact text="Appel trop court pour une transcription." />}
            {selected.transcript === 'READY' && selected.caseId && selected.chips.length > 0 && (
              <SuggestionIA
                key={selected.id}
                title="Résumé proposé par l’IA, à vérifier"
                status={suggestion[selected.id] ?? 'proposed'}
                applyLabel="Appliquer à la fiche"
                appliedText="Suggestion appliquée à la fiche d’appel (démonstration : rien n’est enregistré)."
                ignoredText="Suggestion ignorée. La fiche d’appel reste telle quelle."
                note="Proposé par l’IA, à vérifier. Rien n’est enregistré sans votre validation."
                onApply={() => decide(selected, 'applied')}
                onIgnore={() => decide(selected, 'ignored')}
                onUndo={() => setSuggestion((now) => ({ ...now, [selected.id]: 'proposed' }))}
              >
                <div className={layout.chips}>
                  {selected.chips.map((chip) => (
                    <Badge key={chip} label={chip} tone="violet" variant="outline" />
                  ))}
                </div>
              </SuggestionIA>
            )}
            <div className={layout.inline}>
              <span className={layout.hint}>Écoute, fichier et conservation</span>
              <Information title="Écoute, fichier et conservation">
                <p>
                  Écoute réservée au Directeur et au Responsable du recouvrement ; chaque écoute est notée au journal d’audit. Démonstration : aucun son n’est
                  lu et rien n’est noté.
                </p>
                <p>
                  Fichier déposé par 3CX dans /enregistrements/{selected.extension} : son nom donne le poste, le numéro, la date et l’identifiant de l’appel. Le
                  fichier reste sur le serveur, 6 mois ; Legarec garde son chemin.
                </p>
              </Information>
            </div>
          </aside>
        )}
      </div>
    </>
  );
}
