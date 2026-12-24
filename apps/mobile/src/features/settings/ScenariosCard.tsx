import {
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
import { useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { Select, Toggle } from '../../ui/forms';
import { failureText, Sheet, useConfirm, useToast } from '../../ui/feedback';
import type { IconName } from '../../ui/icons';
import { Badge, Button, Card, css, Failure, Field, Icon, Loading, Problem, Txt } from '../../ui/kit';
import { useAct } from '../useAct';
import { AUDIENCES, checkedScenario, dayValue, draftOf, stepOf, summaryOf, type DraftStep, type ScenarioDraft } from './scenarios';

const ICONS: Record<ScenarioChannel, IconName> = { EMAIL: 'mail', SMS: 'message', CALL: 'phone', LETTER: 'file', REGISTERED_LETTER: 'file' };
const CHANNELS = (Object.keys(SCENARIO_CHANNEL_LABELS) as ScenarioChannel[]).map((value) => ({ value, label: SCENARIO_CHANNEL_LABELS[value] }));

/**
 * Paramètres › Scénarios de relance (13/12/2026): the two of the catalogue and those of the firm, each with its steps.
 * Created, changed, copied and hidden; none removed. Nothing leaves by itself (question 216).
 */
export function ScenariosCard() {
  const { data, error, refetch } = useApi(reminderScenarios, '/reminder-scenarios');
  const change = useChange();
  const { act, busy } = useAct();
  const [draft, setDraft] = useState<ScenarioDraft | null>(null);
  if (!data) return <Card title="Scénarios de relance">{error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />}</Card>;
  const full = data.items.filter((item) => !item.builtIn).length >= SCENARIOS_MAX;
  const toggle = (item: ReminderScenario) => {
    const visibility = (hidden: boolean, version: number) => change(`/reminder-scenarios/${item.id}/visibility`, { method: 'PUT', body: { version, hidden } });
    return act(
      () => visibility(!item.hidden, item.version),
      item.hidden ? `« ${item.name} » est de nouveau proposé.` : `« ${item.name} » n’est plus proposé pour un nouveau mandat ni un nouveau dossier.`,
      () => visibility(item.hidden, item.version + 1),
    );
  };
  return (
    <>
      <Card title="Scénarios de relance">
        <Txt kind="small">
          Chaque mandat et chaque dossier suit un scénario : ses étapes s’affichent sur la fiche du dossier, comptées depuis l’échéance de la plus ancienne
          facture impayée. Aucune étape ne part toute seule, et aucune relance avant le premier courrier du dossier, toujours une lettre recommandée.
        </Txt>
        {data.canEdit && !full && <Button look="secondary" icon="plus" label="Nouveau scénario" onPress={() => setDraft(draftOf(null))} />}
      </Card>
      {data.items.map((item) => (
        <Card key={item.id} title={item.name}>
          <View style={css.wrap}>
            <Badge label={AUDIENCES[item.audience]} tone="neutral" />
            {item.builtIn && <Badge label="Catalogue" tone="info" />}
            {item.hidden && <Badge label="Masqué" tone="warning" />}
          </View>
          <Txt kind="small">{summaryOf(item)}</Txt>
          {sortedSteps(item.steps).map((step, index) => (
            <View key={index} accessible style={{ flexDirection: 'row', gap: 10, opacity: step.active ? 1 : 0.6 }}>
              <Icon name={ICONS[step.channel]} size={20} />
              <View style={css.grow}>
                <Txt kind="strong">{`${scenarioDay(step.day)} · ${SCENARIO_CHANNEL_LABELS[step.channel]}`}</Txt>
                <Txt kind="small" color="text-2">
                  {step.active ? step.title : `${step.title} · désactivée`}
                </Txt>
              </View>
            </View>
          ))}
          {data.canEdit && (
            <View style={css.wrap}>
              <Button look="secondary" label="Modifier" spoken={`Modifier : ${item.name}`} onPress={() => setDraft(draftOf(item))} />
              <Button look="link" label="Dupliquer" spoken={`Dupliquer : ${item.name}`} disabled={full} onPress={() => setDraft(draftOf(item, true))} />
              {!item.builtIn && (
                <Button
                  look="link"
                  label={item.hidden ? 'Réafficher' : 'Masquer'}
                  spoken={`${item.hidden ? 'Réafficher' : 'Masquer'} : ${item.name}`}
                  disabled={busy}
                  onPress={() => void toggle(item)}
                />
              )}
            </View>
          )}
        </Card>
      ))}
      {draft && <Editor start={draft} onClose={() => setDraft(null)} />}
    </>
  );
}

function Editor({ start, onClose }: { start: ScenarioDraft; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const confirm = useConfirm();
  const [draft, setDraft] = useState(start);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<ScenarioDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const setStep = (key: number, patch: Partial<DraftStep>) =>
    setDraft((current) => ({ ...current, steps: current.steps.map((step) => (step.key === key ? { ...step, ...patch } : step)) }));
  const close = () => {
    if (JSON.stringify(draft) === JSON.stringify(start)) return onClose();
    confirm({
      title: 'Quitter sans terminer ?',
      body: 'Ce que vous avez saisi n’est pas enregistré et sera perdu.',
      tone: 'danger',
      confirmLabel: 'Quitter',
      cancelLabel: 'Continuer la saisie',
      onConfirm: onClose,
    });
  };
  const save = async () => {
    const { body, problems: found } = checkedScenario(draft);
    setProblems(found);
    setFailure(body ? '' : 'Une valeur est à corriger : elle est signalée ci-dessus.');
    if (!body) return;
    setSaving(true);
    try {
      if (draft.id) await change(`/reminder-scenarios/${draft.id}`, { method: 'PUT', body: { ...body, version: draft.version } });
      else await change('/reminder-scenarios', { body, schema: reminderScenarioCreated });
      toast({ message: draft.id ? 'Scénario enregistré.' : 'Scénario créé.' });
      onClose();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === 'SCENARIO_NAME_TAKEN') setProblems({ name: 'Un scénario porte déjà ce nom.' });
      else if (code === 'CHANGED') setFailure('Ce scénario a été modifié entre-temps. La liste est à jour : rouvrez-le pour refaire votre modification.');
      else if (code === 'SCENARIOS_FULL') setFailure(`Le cabinet a déjà ${SCENARIOS_MAX} scénarios, masqués compris.`);
      else setFailure(failureText(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet
      title={start.id ? `Modifier « ${start.name} »` : 'Nouveau scénario'}
      busy={saving}
      onClose={close}
      foot={
        <>
          {!!failure && <Problem text={failure} />}
          <Button label={start.id ? 'Enregistrer' : 'Créer le scénario'} busy={saving} onPress={() => void save()} />
          <Button look="secondary" label="Annuler" disabled={saving} onPress={close} />
        </>
      }
    >
      <Field
        label="Nom du scénario"
        maxLength={60}
        editable={!draft.builtIn}
        help={draft.builtIn ? 'Le nom et la clientèle d’un scénario du catalogue ne changent pas.' : undefined}
        value={draft.name}
        error={problems.name}
        onChangeText={(name) => set({ name })}
      />
      <Select
        label="Clientèle"
        disabled={draft.builtIn}
        help="Celle des mandats et dossiers qui suivent ce scénario : les règles des professionnels ou des particuliers s’appliquent."
        value={draft.audience}
        options={(Object.keys(AUDIENCES) as ScenarioDraft['audience'][]).map((value) => ({ value, label: AUDIENCES[value] }))}
        onChange={(audience) => set({ audience })}
      />
      <Txt kind="heading">Étapes, comptées depuis l’échéance de la plus ancienne facture impayée</Txt>
      <Txt kind="small">
        {`Jour : « 7 » pour J+7, « -3 » pour trois jours avant l’échéance (de ${scenarioDay(SCENARIO_DAY_MIN)} à ${scenarioDay(SCENARIO_DAY_MAX)}). Les étapes sont rangées par jour à l’enregistrement.`}
      </Txt>
      {!!problems.steps && <Problem text={problems.steps} />}
      {draft.steps.map((step, index) => {
        const day = dayValue(step.day);
        const number = index + 1;
        return (
          <Card key={step.key} title={`Étape ${number}`}>
            <Txt kind="small">
              {`${Number.isNaN(day) ? 'Jour à saisir' : scenarioDay(day)} · ${SCENARIO_CHANNEL_LABELS[step.channel]}${step.active ? '' : ' · désactivée'}`}
            </Txt>
            <Field
              label="Jour"
              accessibilityLabel={`Jour de l’étape ${number}`}
              keyboardType="numbers-and-punctuation"
              value={step.day}
              error={problems[`${step.key}.day`]}
              onChangeText={(value) => setStep(step.key, { day: value })}
            />
            <Select label={`Canal de l’étape ${number}`} value={step.channel} options={CHANNELS} onChange={(channel) => setStep(step.key, { channel })} />
            <Field
              label="Intitulé"
              accessibilityLabel={`Intitulé de l’étape ${number}`}
              maxLength={80}
              value={step.title}
              error={problems[`${step.key}.title`]}
              onChangeText={(title) => setStep(step.key, { title })}
            />
            <Toggle label={`Étape ${number} active`} value={step.active} onChange={(active) => setStep(step.key, { active })} />
            {draft.steps.length > 1 && (
              <Button
                look="link"
                icon="trash"
                label={`Retirer l’étape ${number}`}
                onPress={() => set({ steps: draft.steps.filter((other) => other.key !== step.key) })}
              />
            )}
          </Card>
        );
      })}
      <Button
        look="secondary"
        icon="plus"
        label="Ajouter une étape"
        disabled={draft.steps.length >= SCENARIO_STEPS_MAX}
        onPress={() => set({ steps: [...draft.steps, stepOf()] })}
      />
    </Sheet>
  );
}
