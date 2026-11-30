import type { SettingsSection } from '@legarec/contracts';
import { Carte, Icone, Interrupteur, Reglage, type IconName } from '@legarec/ui';
import css from './ScenarioStepsCard.module.css';

type Block = SettingsSection['blocks'][number];
export interface ScenarioStepsCardProps {
  block: Block;
  valueOf: (fieldId: string, saved: string) => string;
  checkedOf: (fieldId: string, saved: boolean) => boolean;
  disabled: boolean;
  onChange: (fieldId: string, value: string | boolean) => void;
}

const CHANNELS: Record<string, IconName> = { 'E-mail': 'mail', SMS: 'sms', Appel: 'phone', LRAR: 'file', Courrier: 'file' };
/** « J+7 · E-mail · Relance n°1, rappel amiable » → its day, its channel and its title. */
const stepOf = (label: string) => {
  const [day = '', channel = '', ...title] = label.split(' · ');
  return { day, channel, title: title.join(' · ') || label };
};

/**
 * The steps of a scenario as a timeline, in the order they come after the due date: the day, the channel, the step
 * and its switch. Same fields as before, the same labels for assistive technologies.
 */
export function ScenarioStepsCard({ block, valueOf, checkedOf, disabled, onChange }: ScenarioStepsCardProps) {
  const choice = block.fields.find((field) => field.kind === 'select');
  const steps = block.fields.filter((field) => field.kind === 'switch');
  const active = steps.filter((field) => checkedOf(field.id, field.checked)).length;
  return (
    <Carte title={block.title} description={block.description} padding="none">
      {choice && (
        <Reglage
          first
          kind="select"
          fieldId={choice.id}
          label={choice.label}
          description={`${active} étape${active > 1 ? 's' : ''} active${active > 1 ? 's' : ''} sur ${steps.length}`}
          value={valueOf(choice.id, choice.value)}
          options={choice.options}
          disabled={disabled}
          onChange={(value) => onChange(choice.id, value)}
        />
      )}
      <ol className={css.steps}>
        {steps.map((field) => {
          const step = stepOf(field.label);
          const on = checkedOf(field.id, field.checked);
          return (
            <li key={field.id} className={css.step} data-off={on ? undefined : true}>
              <span className={css.day}>{step.day}</span>
              <span className={css.dot} aria-hidden>
                <Icone icon={CHANNELS[step.channel] ?? 'bell'} size={16} />
              </span>
              <span className={css.text}>
                <span className={css.title}>
                  <span className={css.channel}>{step.channel}</span>
                  {step.title}
                </span>
                {field.description && <span className={css.description}>{field.description}</span>}
              </span>
              <Interrupteur checked={on} locked={field.locked} label={field.label} disabled={disabled} onToggle={(next) => onChange(field.id, next)} />
            </li>
          );
        })}
      </ol>
    </Carte>
  );
}
