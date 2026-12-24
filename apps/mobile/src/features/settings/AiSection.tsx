import { AI_JOURNAL_PAGE, aiBudgetMicro, aiJournal, canAccessTechnicalSettings, settingsHub, settingsSection } from '@legarec/contracts';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { open } from '../../lib/open';
import { useUser } from '../../lib/session';
import { Badge, Button, Card, css, Field, Icon, Loading, Stat, Txt } from '../../ui/kit';
import { Meter } from '../../ui/Meter';
import { activeOf, budgetEuros, budgetFigure, budgetUse, groupsOf, isChoice, providerFigure, serviceFigure, type Figure } from './ai';
import { BlockCard, SettingRow } from './Fields';
import type { Block, FieldProps, SectionForm } from './form';

const ASSISTANT = '/parametres/techniques/assistant';
/** The same page of the journal as its card: one request for all. */
export const JOURNAL = `/ai/journal?page=1&size=${AI_JOURNAL_PAGE}`;

/**
 * Paramètres › Assistant IA (13/12/2026): the state of the assistant first, then its features by what they serve, the guards
 * and the budget. The values shown are those of the form, saved or not.
 */
export function AiSection({ blocks, form }: { blocks: Block[]; form: SectionForm }) {
  const block = (id: string) => blocks.find((item) => item.id === id);
  const features = block('features');
  const guards = block('guards');
  const budget = block('budget');
  return (
    <>
      <Overview form={form} choices={features?.fields.filter(isChoice).map((field) => field.id) ?? []} />
      {features && <Features block={features} form={form} />}
      {guards && <Guards block={guards} form={form} />}
      {budget && (
        <Card title={budget.title}>
          <Txt kind="small">{budget.description}</Txt>
          {budget.fields.map((field) =>
            field.id === 'budget' ? (
              <Budget key={field.id} field={field} form={form} />
            ) : (
              <View key={field.id} style={{ gap: 6 }}>
                <SettingRow field={field} form={form} />
                {field.id === 'models' && <Technical label="Choisir les modèles" />}
              </View>
            ),
          )}
        </Card>
      )}
      {blocks
        .filter((item) => ![features, guards, budget].includes(item))
        .map((item) => (
          <BlockCard key={item.id} block={item} form={form} />
        ))}
    </>
  );
}

/** Leads to Paramètres techniques, for whoever may open them. */
function Technical({ label }: { label: string }) {
  return canAccessTechnicalSettings(useUser()) ? <Button look="link" icon="sliders" label={label} onPress={() => open(ASSISTANT)} /> : null;
}

/** The state of the service, its provider and what the month has cost are kept by the API to the Director and the Developer. */
function Overview({ form, choices }: { form: SectionForm; choices: string[] }) {
  const technical = canAccessTechnicalSettings(useUser());
  const hub = useApi(settingsHub, '/settings/techniques', { enabled: technical });
  const assistant = useApi(settingsSection, '/settings/techniques/assistant', { enabled: technical });
  const journal = useApi(aiJournal, JOURNAL, { enabled: technical });
  const budget = aiBudgetMicro(form.text('budget'));
  const features: Figure = { label: 'Fonctions activées', value: `${choices.filter(form.checked).length} sur ${choices.length}` };
  const figures = technical
    ? [serviceFigure(hub.data), providerFigure(assistant.data), features, budgetFigure(budget, journal.data)]
    : [features, { label: 'Budget mensuel', value: budget === null ? '—' : budgetEuros(budget), sub: 'Alerte à 80 %' }];
  return (
    <Card title="État de l’assistant">
      {hub.isLoading || assistant.isLoading || journal.isLoading ? (
        <Loading />
      ) : (
        <View style={css.wrap}>
          {figures.map((figure) => (
            <Stat key={figure.label} {...figure} />
          ))}
        </View>
      )}
      <Technical label="Régler le fournisseur" />
    </Card>
  );
}

function Features({ block, form }: { block: Block; form: SectionForm }) {
  const count = (fields: Block['fields']) => {
    const choices = fields.filter(isChoice);
    return { on: choices.filter((field) => form.checked(field.id)).length, total: choices.length };
  };
  const all = count(block.fields);
  return (
    <Card title={block.title}>
      <Badge label={activeOf(all.on, all.total)} tone={all.on > 0 ? 'violet' : 'neutral'} />
      <Txt kind="small">{block.description}</Txt>
      {groupsOf(block.fields).map((group) => {
        const { on, total } = count(group.fields);
        return (
          <View key={group.label} style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name={group.icon} size={18} color="violet-fg" />
              <Txt kind="strong" heading style={css.grow}>
                {group.label}
              </Txt>
              <Txt kind="small">{activeOf(on, total)}</Txt>
            </View>
            {group.fields.map((field) => (
              <SettingRow key={field.id} field={field} form={form} />
            ))}
          </View>
        );
      })}
    </Card>
  );
}

/** Fixed rules, listed as such rather than as switches that cannot move. */
function Guards({ block, form }: { block: Block; form: SectionForm }) {
  const fixed = block.fields.filter((field) => field.kind === 'switch' && field.locked && field.checked);
  return (
    <Card title={block.title}>
      {fixed.length > 0 && <Badge label="Toujours actifs" tone="success" />}
      <Txt kind="small">{block.description}</Txt>
      {fixed.map((field) => (
        <View key={field.id} accessible style={{ flexDirection: 'row', gap: 10 }}>
          <Icon name="shield" size={20} color="success-fg" />
          <View style={css.grow}>
            <Txt kind="strong">{field.label}</Txt>
            {!!field.description && <Txt kind="small">{field.description}</Txt>}
          </View>
        </View>
      ))}
      {block.fields
        .filter((field) => !fixed.includes(field))
        .map((field) => (
          <SettingRow key={field.id} field={field} form={form} />
        ))}
    </Card>
  );
}

const bare = (value: string) => value.replace(/[\s\u00a0\u202f\u20ac]/gu, '');
/** The budget typed as an amount; what is saved stays « 40 € ». */
function Budget({ field, form }: FieldProps) {
  const technical = canAccessTechnicalSettings(useUser());
  const { data } = useApi(aiJournal, JOURNAL, { enabled: technical });
  const current = form.text(field.id);
  const budget = aiBudgetMicro(current);
  const spent = data?.monthSpentMicro;
  const use = budget && spent !== undefined ? budgetUse(budget, spent) : null;
  return (
    <>
      <Field
        label={`${field.label} (€ par mois)`}
        help={field.description}
        keyboardType="decimal-pad"
        placeholder="40"
        value={bare(current)}
        editable={!form.disabled}
        error={form.problems[field.id]}
        // As it is saved, as soon as it is an amount: a value put back as it was is no change.
        onChangeText={(text) => form.set(field.id, aiBudgetMicro(text) === null ? text : `${bare(text)} €`)}
      />
      {use && budget && spent !== undefined ? (
        <Meter
          label="Consommés ce mois"
          value={`${use.shown} %`}
          percent={use.share}
          tone={use.tone}
          detail={`${budgetEuros(spent)} consommés ce mois sur ${budgetEuros(budget)} (${use.shown} %)${use.note ? ` : ${use.note}.` : '.'}`}
        />
      ) : (
        spent !== undefined && <Txt kind="small">{budgetEuros(spent)} consommés ce mois.</Txt>
      )}
    </>
  );
}
