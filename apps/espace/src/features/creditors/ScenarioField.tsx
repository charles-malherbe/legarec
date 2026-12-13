import { reminderScenarios, SCENARIO_LABELS, type ReminderScenario } from '@legarec/contracts';
import { Champ } from '@legarec/ui';
import { useApi } from '../../app/data';

type Code = ReminderScenario['audience'];
/** What a mandate or a case keeps (13/12/2026): the code of its clientele, and the scenario of the firm if any. */
export interface ScenarioValue {
  scenario: Code;
  scenarioId: string | null;
}
const isCode = (value: string): value is Code => value === 'BUSINESS' || value === 'CONSUMER';

/**
 * « Scénario de relance » of a mandate or of a case: the two of the catalogue, named by their code as before, then those of
 * the firm that are not hidden. One hidden since stays offered where it is already followed (`kept`).
 */
export function ScenarioField({
  value,
  onChange,
  help,
  kept = null,
}: {
  value: ScenarioValue;
  onChange: (next: ScenarioValue) => void;
  help?: string;
  kept?: string | null;
}) {
  const items = useApi(reminderScenarios, '/reminder-scenarios').data?.items;
  const options = items
    ? items
        .filter((item) => !item.hidden || item.id === value.scenarioId || item.id === kept)
        .map((item) => ({ value: item.builtIn ? item.audience : item.id, label: item.hidden ? `${item.name} (masqué)` : item.name }))
    : Object.entries(SCENARIO_LABELS).map(([code, label]) => ({ value: code, label }));
  return (
    <Champ
      label="Scénario de relance"
      type="select"
      value={value.scenarioId ?? value.scenario}
      options={options}
      {...(help ? { help } : {})}
      onChange={(next) => {
        if (isCode(next)) return onChange({ scenario: next, scenarioId: null });
        const found = items?.find((item) => item.id === next);
        if (found) onChange({ scenario: found.audience, scenarioId: found.id });
      }}
    />
  );
}
