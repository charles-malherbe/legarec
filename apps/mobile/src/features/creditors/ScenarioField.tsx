import { reminderScenarios, SCENARIO_LABELS, type ReminderScenario } from '@legarec/contracts';
import { useApi } from '../../lib/data';
import { Select } from '../../ui/forms';

type Code = ReminderScenario['audience'];
/** What a mandate or a case keeps (13/12/2026): the code of its clientele, and the scenario of the firm if any. */
export interface ScenarioValue {
  scenario: Code;
  scenarioId: string | null;
}
/** The two scenarios of the catalogue, then those of the firm; one hidden since stays offered where it is followed (`kept`). */
export function ScenarioField(props: { value: ScenarioValue; onChange: (next: ScenarioValue) => void; help?: string; kept?: string | null }) {
  const { value, onChange, help, kept = null } = props;
  const items = useApi(reminderScenarios, '/reminder-scenarios').data?.items;
  const options = items
    ? items
        .filter((item) => !item.hidden || item.id === value.scenarioId || item.id === kept)
        .map((item) => ({ value: item.builtIn ? item.audience : item.id, label: item.hidden ? `${item.name} (masqué)` : item.name }))
    : Object.entries(SCENARIO_LABELS).map(([code, label]) => ({ value: code, label }));
  return (
    <Select
      label="Scénario de relance"
      value={value.scenarioId ?? value.scenario}
      options={options}
      help={help}
      onChange={(next) => {
        if (next === 'BUSINESS' || next === 'CONSUMER') return onChange({ scenario: next, scenarioId: null });
        const found = items?.find((item) => item.id === next);
        if (found) onChange({ scenario: found.audience, scenarioId: found.id });
      }}
    />
  );
}
