import {
  newReminderScenario,
  reminderScenarioCreated,
  reminderScenarios,
  SCENARIO_CHANNEL_LABELS,
  SCENARIO_DAY_MAX,
  SCENARIO_DAY_MIN,
  SCENARIO_STEPS_MAX,
  SCENARIOS_MAX,
  scenarioDay,
  sortedSteps,
  type ReminderScenario,
  type ScenarioChannel,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, Champ, ChampNombre, EtatListe, Icone, Interrupteur, useToast, type IconName } from '@legarec/ui';
import { useId, useState } from 'react';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import css from './ScenariosCard.module.css';

const ICONS: Record<ScenarioChannel, IconName> = { EMAIL: 'mail', SMS: 'sms', CALL: 'phone', LETTER: 'file', REGISTERED_LETTER: 'file' };
const CHANNELS = Object.entries(SCENARIO_CHANNEL_LABELS).map(([value, label]) => ({ value, label }));
const AUDIENCES = [
  { value: 'BUSINESS', label: 'Professionnels' },
  { value: 'CONSUMER', label: 'Particuliers' },
];
const AUDIENCE_LABELS: Record<ReminderScenario['audience'], string> = { BUSINESS: 'Professionnels', CONSUMER: 'Particuliers' };

interface DraftStep {
  key: number;
  day: string;
  channel: ScenarioChannel;
  title: string;
  active: boolean;
}
interface Draft {
  id: string | null;
  version: number;
  builtIn: boolean;
  name: string;
  audience: ReminderScenario['audience'];
  steps: DraftStep[];
}
type Problems = Record<string, string>;

let keys = 0;
const stepOf = (step?: ReminderScenario['steps'][number]): DraftStep => ({
  key: ++keys,
  day: step ? String(step.day) : '',
  channel: step?.channel ?? 'EMAIL',
  title: step?.title ?? '',
  active: step?.active ?? true,
});
const draftOf = (item: ReminderScenario | null, copy = false): Draft => ({
  id: item && !copy ? item.id : null,
  version: item && !copy ? item.version : 0,
  builtIn: Boolean(item?.builtIn && !copy),
  name: item ? (copy ? `Copie de ${item.name}`.slice(0, 60) : item.name) : '',
  audience: item?.audience ?? 'BUSINESS',
  steps: item ? item.steps.map(stepOf) : [stepOf()],
});
/** « 7 », « −3 », « +21 »: the day typed, a minus sign as well as a hyphen; empty or anything else is no number. */
const dayValue = (text: string) => {
  const typed = text.trim().replace('−', '-').replace(/^\+/u, '');
  return /^-?\d+$/u.test(typed) ? Number(typed) : Number.NaN;
};
const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;
const summary = (item: ReminderScenario) => {
  const active = item.steps.filter((step) => step.active).length;
  const steps = `${plural(active, 'étape active', 'étapes actives')} sur ${item.steps.length}`;
  return item.uses ? `${steps} · suivi par ${plural(item.uses, 'mandat ou dossier ouvert', 'mandats ou dossiers ouverts')}` : steps;
};

/**
 * Its steps at a glance, under its name (14/12/2026, « Améliorer page scénarios de relance »): the day and the channel of
 * each, in the order of their day; those turned off greyed and said so.
 */
function Frise({ item }: { item: ReminderScenario }) {
  return (
    <ol className={css.frise} aria-label={`Étapes de « ${item.name} »`}>
      {sortedSteps(item.steps).map((step, index) => (
        <li key={index} className={css.chip} data-off={step.active ? undefined : true}>
          <Icone icon={ICONS[step.channel]} size={14} />
          <span className={css.chipDay}>{scenarioDay(step.day)}</span>
          <span>{SCENARIO_CHANNEL_LABELS[step.channel]}</span>
          {!step.active && <span className={css.chipOff}>désactivée</span>}
        </li>
      ))}
    </ol>
  );
}

/** Its steps as a timeline, in the order of their day; those turned off greyed, with a badge. */
function Steps({ item }: { item: ReminderScenario }) {
  return (
    <ol className={css.steps}>
      {sortedSteps(item.steps).map((step, index) => (
        <li key={index} className={css.step} data-off={step.active ? undefined : true}>
          <span className={css.day}>{scenarioDay(step.day)}</span>
          <span className={css.dot} aria-hidden>
            <Icone icon={ICONS[step.channel]} size={16} />
          </span>
          <span className={css.text}>
            <span className={css.title}>
              <span className={css.channel}>{SCENARIO_CHANNEL_LABELS[step.channel]}</span>
              {step.title}
            </span>
          </span>
          {!step.active && <Badge label="Désactivée" tone="neutral" size="sm" />}
        </li>
      ))}
    </ol>
  );
}

/**
 * Paramètres › Scénarios de relance (13/12/2026, « créer nos propres scénarios de relance »): the two of the catalogue and
 * those of the firm, each with its steps. Created, changed, copied and hidden by the Director or the holder of the
 * administrative delegation; none removed. Nothing leaves by itself (question 216).
 */
export function ScenariosCard() {
  const query = useApi(reminderScenarios, '/reminder-scenarios');
  const change = useChange();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [problems, setProblems] = useState<Problems>({});
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const formId = useId();
  const data = query.data;
  const canEdit = Boolean(data?.canEdit);
  const full = (data?.items.filter((item) => !item.builtIn).length ?? 0) >= SCENARIOS_MAX;

  const open = (next: Draft) => {
    setDraft(next);
    setProblems({});
    setFailure('');
  };
  const setStep = (key: number, patch: Partial<DraftStep>) =>
    setDraft((current) => current && { ...current, steps: current.steps.map((step) => (step.key === key ? { ...step, ...patch } : step)) });

  const save = async () => {
    if (!draft) return;
    const body = {
      name: draft.name,
      audience: draft.audience,
      steps: draft.steps.map(({ day, channel, title, active }) => ({ day: dayValue(day), channel, title, active })),
    };
    const parsed = newReminderScenario.safeParse(body);
    if (!parsed.success) {
      const found: Problems = {};
      for (const issue of parsed.error.issues) {
        const [field, index, part] = issue.path;
        const where = field === 'steps' && typeof index === 'number' ? `${draft.steps[index]?.key}.${String(part ?? 'steps')}` : String(field ?? 'form');
        found[where] ??= issue.message;
      }
      setProblems(found);
      return;
    }
    setProblems({});
    setFailure('');
    setSaving(true);
    try {
      if (draft.id) await change(`/reminder-scenarios/${draft.id}`, { method: 'PUT', body: { ...parsed.data, version: draft.version } });
      else await change('/reminder-scenarios', { body: parsed.data, schema: reminderScenarioCreated });
      toast({ message: draft.id ? 'Scénario enregistré.' : 'Scénario créé.' });
      setDraft(null);
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined;
      if (code === 'SCENARIO_NAME_TAKEN') setProblems({ name: 'Un scénario porte déjà ce nom.' });
      else if (code === 'CHANGED') setFailure('Ce scénario a été modifié entre-temps. La liste est à jour : rouvrez-le pour refaire votre modification.');
      else if (code === 'SCENARIOS_FULL') setFailure(`Le cabinet a déjà ${SCENARIOS_MAX} scénarios, masqués compris.`);
      else setFailure('L’enregistrement a échoué. Réessayez dans un instant.');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (item: ReminderScenario) => {
    const visibility = (hidden: boolean, version: number) => change(`/reminder-scenarios/${item.id}/visibility`, { method: 'PUT', body: { version, hidden } });
    try {
      await visibility(!item.hidden, item.version);
      toast({
        message: item.hidden ? `« ${item.name} » est de nouveau proposé.` : `« ${item.name} » n’est plus proposé pour un nouveau mandat ni un nouveau dossier.`,
        undo: () => void visibility(item.hidden, item.version + 1).catch(() => toast({ message: 'L’annulation a échoué.', tone: 'danger' })),
      });
    } catch {
      toast({ message: 'Le changement a échoué : la liste est à jour, réessayez.', tone: 'danger' });
    }
  };

  const editor = (current: Draft) => (
    <form
      id={formId}
      className={css.editor}
      aria-label={current.id ? `Modifier « ${current.name} »` : 'Nouveau scénario'}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className={css.fields}>
        <Champ
          label="Nom du scénario"
          value={current.name}
          maxLength={60}
          disabled={current.builtIn}
          error={problems.name}
          help={current.builtIn ? 'Le nom et la clientèle d’un scénario du catalogue ne changent pas.' : undefined}
          onChange={(name) => setDraft({ ...current, name })}
        />
        <Champ
          label="Clientèle"
          type="select"
          value={current.audience}
          options={AUDIENCES}
          disabled={current.builtIn}
          help="Celle des mandats et dossiers qui suivent ce scénario : les règles des professionnels ou des particuliers s’appliquent."
          onChange={(audience) => setDraft({ ...current, audience: audience as Draft['audience'] })}
        />
      </div>
      <fieldset className={css.stepsEditor}>
        <legend>Étapes, comptées depuis l’échéance de la plus ancienne facture impayée</legend>
        <p className={css.hint}>
          Jour : « 7 » pour J+7, « -3 » pour trois jours avant l’échéance (de {scenarioDay(SCENARIO_DAY_MIN)} à {scenarioDay(SCENARIO_DAY_MAX)}). Les étapes
          sont rangées par jour à l’enregistrement.
        </p>
        {problems.steps && <p className={css.error}>{problems.steps}</p>}
        <ol className={css.rows}>
          {current.steps.map((step, index) => {
            const day = dayValue(step.day);
            return (
              <li key={step.key} className={css.row}>
                <div className={css.rowHead}>
                  <span className={css.rowTitle}>Étape {index + 1}</span>
                  <span className={css.rowRead} aria-hidden>
                    {Number.isNaN(day) ? 'Jour à saisir' : scenarioDay(day)} · {SCENARIO_CHANNEL_LABELS[step.channel]}
                    {step.active ? '' : ' · désactivée'}
                  </span>
                </div>
                <div className={css.remove}>
                  <Bouton
                    label={`Retirer l’étape ${index + 1}`}
                    variant="ghost"
                    size="sm"
                    icon="trash"
                    iconOnly
                    disabled={current.steps.length === 1}
                    onPress={() => setDraft({ ...current, steps: current.steps.filter((other) => other.key !== step.key) })}
                  />
                </div>
                {/* The short words above the fields are for the eye; each field keeps its full name for a screen reader. */}
                <div className={css.rowFields}>
                  <div>
                    <span aria-hidden className={css.caption}>
                      Jour
                    </span>
                    <ChampNombre
                      label={`Jour de l’étape ${index + 1}`}
                      hideLabel
                      prefix="J"
                      value={step.day}
                      min={-999}
                      max={9999}
                      error={problems[`${step.key}.day`]}
                      onChange={(value) => setStep(step.key, { day: value })}
                    />
                  </div>
                  <div>
                    <span aria-hidden className={css.caption}>
                      Canal
                    </span>
                    <Champ
                      label={`Canal de l’étape ${index + 1}`}
                      hideLabel
                      type="select"
                      value={step.channel}
                      options={CHANNELS}
                      onChange={(channel) => setStep(step.key, { channel: channel as ScenarioChannel })}
                    />
                  </div>
                  <div className={css.wide}>
                    <span aria-hidden className={css.caption}>
                      Intitulé
                    </span>
                    <Champ
                      label={`Intitulé de l’étape ${index + 1}`}
                      hideLabel
                      value={step.title}
                      maxLength={80}
                      error={problems[`${step.key}.title`]}
                      onChange={(title) => setStep(step.key, { title })}
                    />
                  </div>
                  <div className={css.toggle}>
                    <span aria-hidden className={css.caption}>
                      Active
                    </span>
                    <div className={css.toggleBox}>
                      <Interrupteur checked={step.active} label={`Étape ${index + 1} active`} onToggle={(active) => setStep(step.key, { active })} />
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <Bouton
          label="Ajouter une étape"
          variant="secondary"
          icon="plus"
          disabled={current.steps.length >= SCENARIO_STEPS_MAX}
          onPress={() => setDraft({ ...current, steps: [...current.steps, stepOf()] })}
        />
      </fieldset>
      {failure && <Alerte tone="danger" text={failure} />}
      <div className={css.actions}>
        <Bouton label={current.id ? 'Enregistrer' : 'Créer le scénario'} type="submit" loading={saving} />
        <Bouton label="Annuler" variant="secondary" onPress={() => setDraft(null)} />
      </div>
    </form>
  );

  return (
    <Carte
      title="Scénarios de relance"
      description="Chaque mandat et chaque dossier suit un scénario : ses étapes s’affichent sur la fiche du dossier, comptées depuis l’échéance de la plus ancienne facture impayée. Aucune étape ne part toute seule, et aucune relance avant le premier courrier du dossier, toujours une lettre recommandée."
      padding="none"
      {...(canEdit && !draft && !full ? { actionLabel: 'Nouveau scénario', actionIcon: 'plus' as const, onAction: () => open(draftOf(null)) } : {})}
    >
      {query.isPending ? (
        <EtatListe kind="loading" compact />
      ) : query.isError || !data ? (
        <EtatListe kind="error" compact actionLabel="Réessayer" onAction={() => void query.refetch()} />
      ) : (
        <>
          {draft && !draft.id && editor(draft)}
          <ul className={css.list}>
            {data.items.map((item) => (
              <li key={item.id} className={css.item} data-hidden={item.hidden ? true : undefined}>
                <div className={css.head}>
                  <div className={css.name}>
                    <h3>{item.name}</h3>
                    <span className={css.badges}>
                      <Badge label={AUDIENCE_LABELS[item.audience]} tone="neutral" size="sm" />
                      {item.builtIn && <Badge label="Catalogue" tone="info" size="sm" />}
                      {item.hidden && <Badge label="Masqué" tone="warning" size="sm" />}
                    </span>
                    <span className={css.summary}>{summary(item)}</span>
                  </div>
                  {canEdit && draft?.id !== item.id && (
                    <span className={css.buttons}>
                      <Bouton label="Modifier" variant="secondary" size="sm" onPress={() => open(draftOf(item))} />
                      <Bouton label="Dupliquer" variant="ghost" size="sm" disabled={full} onPress={() => open(draftOf(item, true))} />
                      {!item.builtIn && <Bouton label={item.hidden ? 'Réafficher' : 'Masquer'} variant="ghost" size="sm" onPress={() => void toggle(item)} />}
                    </span>
                  )}
                </div>
                <div className={css.friseLine}>
                  <Frise item={item} />
                </div>
                {draft?.id === item.id ? (
                  editor(draft)
                ) : (
                  <details className={css.details}>
                    <summary>Voir l’intitulé des {plural(item.steps.length, 'étape', 'étapes')}</summary>
                    <Steps item={item} />
                  </details>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Carte>
  );
}
