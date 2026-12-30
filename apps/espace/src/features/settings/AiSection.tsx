import {
  AI_JOURNAL_PAGE,
  aiBudgetMicro,
  aiJournal,
  canAccessTechnicalSettings,
  settingsHub,
  settingsSection,
  type AiJournal,
  type SettingsHub,
  type SettingsSection,
} from '@legarec/contracts';
import { LigneChiffres, Bouton, Carte, Icone, Indicateur, Reglage, type IconName, type IndicateurProps, explained } from '@legarec/ui';
import { useId } from 'react';
import layout from '@legarec/ui/layout.module.css';
import { useApi } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { AiBudgetCard, budgetEuros, budgetUse } from './AiBudgetCard';
import css from './AiSection.module.css';

type Block = SettingsSection['blocks'][number];
type Field = Block['fields'][number];

/** The blocks of Paramètres › Assistant IA laid out here; any other one keeps the common layout of SectionBody. */
export const AI_BLOCKS = ['features', 'guards', 'budget'];

/**
 * The features by what they serve (13/12/2026), each group in the order of the settings, which it keeps: one added later
 * to no group shows under « Autres fonctions » rather than disappear.
 */
const GROUPS: { label: string; icon: IconName; ids: string[] }[] = [
  { label: 'Appels, e-mails et SMS', icon: 'phone', ids: ['ia1', 'ia2', 'ia3', 'ia12'] },
  { label: 'Dossiers', icon: 'file', ids: ['ia4', 'ia4-auto', 'ia13', 'ia11'] },
  { label: 'Imports et recherche', icon: 'upload', ids: ['ia7', 'ia5', 'ia6'] },
  { label: 'Rapports', icon: 'chart', ids: ['ia8', 'ia9', 'ia10'] },
];
const OTHERS = { label: 'Autres fonctions', icon: 'sparkle' as IconName };

/** « 2 activées sur 3 ». */
const activeOf = (on: number, total: number) => `${on} activée${on > 1 ? 's' : ''} sur ${total}`;
const isChoice = (field: Field) => field.kind === 'switch' && !field.locked;

export interface AiSectionProps {
  blocks: Block[];
  valueOf: (fieldId: string, saved: string) => string;
  checkedOf: (fieldId: string, saved: boolean) => boolean;
  problems: Record<string, string>;
  disabled: boolean;
  onChange: (fieldId: string, value: string | boolean) => void;
}

/**
 * Paramètres › Assistant IA (13/12/2026): the state of the assistant first, then the features grouped by what they serve,
 * beside the guards and the budget. Every setting of the catalogue stays, with its label; the values shown are those of
 * the form, saved or not.
 */
export function AiSection({ blocks, valueOf, checkedOf, problems, disabled, onChange }: AiSectionProps) {
  const features = blocks.find((item) => item.id === 'features');
  const guards = blocks.find((item) => item.id === 'guards');
  const budget = blocks.find((item) => item.id === 'budget');
  const choices = features?.fields.filter(isChoice) ?? [];
  const budgetField = budget?.fields.find((field) => field.id === 'budget');
  return (
    <div className={`${layout.stack} ${css.page}`}>
      <AiOverview
        on={choices.filter((field) => checkedOf(field.id, field.checked)).length}
        total={choices.length}
        budget={budgetField ? aiBudgetMicro(valueOf(budgetField.id, budgetField.value)) : null}
      />
      <div className={css.columns}>
        {features && <AiFeaturesCard block={features} valueOf={valueOf} checkedOf={checkedOf} problems={problems} disabled={disabled} onChange={onChange} />}
        {(guards || budget) && (
          <div className={layout.stack}>
            {guards && <AiGuardsCard block={guards} valueOf={valueOf} checkedOf={checkedOf} problems={problems} disabled={disabled} onChange={onChange} />}
            {budget && <AiBudgetCard block={budget} valueOf={valueOf} problems={problems} disabled={disabled} onChange={onChange} />}
          </div>
        )}
      </div>
    </div>
  );
}

type Figure = Omit<IndicateurProps, 'variant'>;
const TONES: Record<string, IndicateurProps['tone']> = { success: 'success', warning: 'warning', danger: 'danger' };

/**
 * « État de l’assistant »: whether the server runs it (as the tile of Paramètres techniques says it), whether its provider
 * is set, how many features are on and what the month has cost. Only the Director and the Developer read the first two and
 * the cost, which the API keeps to them; the others see the features and the budget.
 */
function AiOverview({ on, total, budget }: { on: number; total: number; budget: number | null }) {
  const user = useCurrentUser();
  const technical = canAccessTechnicalSettings(user);
  const titleId = useId();
  const hub = useApi(settingsHub, '/settings/techniques', { enabled: technical });
  const assistant = useApi(settingsSection, '/settings/techniques/assistant', { enabled: technical });
  // The same page of the journal as the cards below: one request for all.
  const journal = useApi(aiJournal, `/ai/journal?page=1&size=${AI_JOURNAL_PAGE}`, { enabled: technical });
  const features: Figure = { label: 'Fonctions activées', value: `${on} sur ${total}` };
  const figures: Figure[] = technical
    ? [serviceFigure(hub), providerFigure(assistant), features, budgetFigure(budget, journal)]
    : [features, { label: 'Budget mensuel', value: budget === null ? '—' : budgetEuros(budget), sub: 'Alerte à 80 %' }];
  return (
    <section aria-labelledby={titleId} className={`${layout.card} ${css.overview}`}>
      <div className={css.overviewHead}>
        <h2 id={titleId} className={css.overviewTitle}>
          <Icone icon="sparkle" size={16} />
          État de l’assistant
        </h2>
        {technical && <Bouton variant="link" size="sm" label="Régler le fournisseur" iconRight="arrow-right" href="/parametres/techniques/assistant" />}
      </div>
      <LigneChiffres label="Chiffres de l’assistant">
        <div className={css.figures}>
          {figures.map((figure) => (
            <div key={figure.label}>
              <Indicateur variant="cell" {...figure} />
            </div>
          ))}
        </div>
      </LigneChiffres>
    </section>
  );
}

type Query<T> = { data?: T | undefined; error: unknown };
const unavailable = (label: string, sub: string): Figure => ({ label, value: '—', sub });

function serviceFigure({ data, error }: Query<SettingsHub>): Figure {
  const label = 'Service';
  if (!data) return error ? unavailable(label, 'État indisponible') : { label, value: '', loading: true };
  const tile = data.groups.flatMap((group) => group.tiles).find((item) => item.id === 'assistant');
  if (!tile) return unavailable(label, 'État indisponible');
  const serving = tile.statusTone === 'success';
  return { label, value: tile.status, tone: TONES[tile.statusTone] ?? 'default', sub: serving ? 'Pour les fonctions activées' : 'Aucune donnée n’est envoyée' };
}

/** Set: a provider with its two models and its two prices, and its address for a provider compatible with OpenAI. */
function providerFigure({ data, error }: Query<SettingsSection>): Figure {
  const label = 'Fournisseur';
  if (!data) return error ? unavailable(label, 'État indisponible') : { label, value: '', loading: true };
  const fields = new Map(data.blocks.flatMap((block) => block.fields).map((field) => [field.id, field.value.trim()]));
  const provider = fields.get('provider') ?? '';
  const missing = [
    provider === 'Compatible OpenAI' && !fields.get('base-url') ? 'adresse' : null,
    !fields.get('fast') || !fields.get('advanced') ? 'modèles' : null,
    !fields.get('price-input') || !fields.get('price-output') ? 'prix' : null,
  ].filter((part) => part !== null);
  if (!provider) return { label, value: 'À régler', tone: 'warning', sub: 'Fournisseur à choisir' };
  if (missing.length === 0) return { label, value: 'Réglé', tone: 'success', sub: provider };
  const list = missing.length > 1 ? `${missing.slice(0, -1).join(', ')} et ${missing.at(-1)}` : missing[0]!;
  return { label, value: 'À régler', tone: 'warning', sub: `${list.charAt(0).toUpperCase()}${list.slice(1)} à compléter` };
}

function budgetFigure(budget: number | null, { data, error }: Query<AiJournal>): Figure {
  const label = 'Budget du mois';
  if (!data) return error ? unavailable(label, 'Consommation indisponible') : { label, value: '', loading: true };
  const spent = data.monthSpentMicro;
  // A budget typed that is not an amount yet, or a budget of nothing: what the month has cost, without a share.
  if (budget === null) return { label, value: budgetEuros(spent), sub: 'Consommés ce mois · budget à corriger' };
  if (budget === 0) return { label, value: budgetEuros(spent), sub: 'Budget à 0 € : fonctions en pause', tone: 'danger' };
  const use = budgetUse(budget, spent);
  return {
    label,
    value: `${use.shown} %`,
    tone: use.tone === 'success' ? 'default' : use.tone,
    bar: use.share,
    barTone: use.tone,
    sub: `${budgetEuros(spent)} consommés sur ${budgetEuros(budget)}${use.note ? ` : ${use.note}` : ''}`,
  };
}

type CardProps = Omit<AiSectionProps, 'blocks'> & { block: Block };

/** One row of a setting, as SectionBody shows it. */
function Row({ field, first, valueOf, checkedOf, problems, disabled, onChange }: Omit<CardProps, 'block'> & { field: Field; first: boolean }) {
  return (
    <Reglage
      first={first}
      kind={field.kind}
      label={field.label}
      description={field.description}
      value={valueOf(field.id, field.value)}
      checked={checkedOf(field.id, field.checked)}
      options={field.options}
      locked={field.locked}
      disabled={disabled || (field.locked && field.kind === 'text')}
      status={field.status ?? undefined}
      statusTone={field.statusTone}
      error={problems[field.id]}
      onChange={(value) => onChange(field.id, value)}
      onToggle={(value) => onChange(field.id, value)}
    />
  );
}

/** « Fonctions »: the switches by group, each group with how many of its features are on. */
function AiFeaturesCard({ block, ...rest }: CardProps) {
  const id = useId();
  const known = new Set(GROUPS.flatMap((group) => group.ids));
  const groups = [
    ...GROUPS.map((group) => ({ ...group, fields: block.fields.filter((field) => group.ids.includes(field.id)) })),
    { ...OTHERS, fields: block.fields.filter((field) => !known.has(field.id)) },
  ].filter((group) => group.fields.length > 0);
  const count = (fields: Field[]) => {
    const choices = fields.filter(isChoice);
    return activeOf(choices.filter((field) => rest.checkedOf(field.id, field.checked)).length, choices.length);
  };
  const on = block.fields.filter((field) => isChoice(field) && rest.checkedOf(field.id, field.checked)).length;
  return (
    <Carte title={block.title} {...explained(block.description)} badge={count(block.fields)} badgeTone={on > 0 ? 'violet' : 'neutral'} padding="none">
      {groups.map((group, index) => (
        <section key={group.label} aria-labelledby={`${id}-${index}`} className={css.group}>
          <div className={css.groupHead}>
            <span className={css.groupIcon}>
              <Icone icon={group.icon} size={14} />
            </span>
            <h3 id={`${id}-${index}`} className={css.groupTitle}>
              {group.label}
            </h3>
            <span className={css.groupCount}>{count(group.fields)}</span>
          </div>
          {group.fields.map((field, row) => (
            <Row key={field.id} field={field} first={row === 0} {...rest} />
          ))}
        </section>
      ))}
    </Carte>
  );
}

/** « Garde-fous »: fixed rules, listed as such rather than as switches that cannot move; any other field keeps its row. */
function AiGuardsCard({ block, ...rest }: CardProps) {
  const fixed = block.fields.filter((field) => field.kind === 'switch' && field.locked && field.checked);
  const others = block.fields.filter((field) => !fixed.includes(field));
  return (
    <Carte title={block.title} {...explained(block.description)} badge={fixed.length > 0 ? 'Toujours actifs' : undefined} badgeTone="success" padding="none">
      {fixed.length > 0 && (
        <ul className={css.guards}>
          {fixed.map((field) => (
            <li key={field.id}>
              <span className={css.guardIcon}>
                <Icone icon="shield" size={14} />
              </span>
              <span className={layout.text}>
                <span className={css.guardLabel}>{field.label}</span>
                {field.description && <span className={css.guardText}>{field.description}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {others.map((field, index) => (
        <Row key={field.id} field={field} first={fixed.length === 0 && index === 0} {...rest} />
      ))}
    </Carte>
  );
}
