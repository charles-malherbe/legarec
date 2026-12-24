import {
  AI_DECISION_LABELS,
  AI_OUTCOME_LABELS,
  formatEuros,
  type AiJournal,
  type AiJournalEntry,
  type SettingField,
  type SettingsHub,
  type SettingsSection,
} from '@legarec/contracts';
import type { IconName } from '../../ui/icons';
import type { Tone } from '../../ui/theme';

/** The features by what they serve (13/12/2026); one added later to no group shows under « Autres fonctions ». */
const GROUPS: { label: string; icon: IconName; ids: string[] }[] = [
  { label: 'Appels, e-mails et SMS', icon: 'phone', ids: ['ia1', 'ia2', 'ia3', 'ia12'] },
  { label: 'Dossiers', icon: 'file', ids: ['ia4', 'ia4-auto', 'ia11'] },
  { label: 'Imports et recherche', icon: 'upload', ids: ['ia7', 'ia5', 'ia6'] },
  { label: 'Rapports', icon: 'chart', ids: ['ia8', 'ia9', 'ia10'] },
];
export function groupsOf(fields: readonly SettingField[]) {
  const known = new Set(GROUPS.flatMap((group) => group.ids));
  return [
    ...GROUPS.map(({ label, icon, ids }) => ({ label, icon, fields: fields.filter((field) => ids.includes(field.id)) })),
    { label: 'Autres fonctions', icon: 'sparkle' as IconName, fields: fields.filter((field) => !known.has(field.id)) },
  ].filter((group) => group.fields.length > 0);
}
/** A feature that may be turned on or off. */
export const isChoice = (field: SettingField) => field.kind === 'switch' && !field.locked;
/** « 2 activées sur 3 ». */
export const activeOf = (on: number, total: number) => `${on} activée${on > 1 ? 's' : ''} sur ${total}`;

/** « 40 € », « 12.50 € »: an amount in millionths of a euro, as the budget is said. */
export const budgetEuros = (micro: number) => formatEuros(micro / 1_000_000, { minimumFractionDigits: micro % 1_000_000 ? 2 : 0 });
/** What the month has cost against a budget that is not zero: warned from 80 % as the Director is, paused from 100 %. */
export function budgetUse(budget: number, spent: number) {
  const share = (spent * 100) / budget;
  const tone: Tone = share >= 100 ? 'danger' : share >= 80 ? 'warning' : 'success';
  const note = share >= 100 ? 'fonctions en pause jusqu’au mois prochain' : share >= 80 ? 'seuil d’alerte atteint' : null;
  return { share, shown: Math.min(Math.round(share), 999), tone, note };
}

export interface Figure {
  label: string;
  value: string;
  sub?: string;
  tone?: Tone;
}
const UNKNOWN: Omit<Figure, 'label'> = { value: '—', sub: 'État indisponible' };
/** Whether the server runs the assistant, as the tile of Paramètres techniques says it. */
export function serviceFigure(hub: SettingsHub | undefined): Figure {
  const label = 'Service';
  const tile = hub?.groups.flatMap((group) => group.tiles).find((item) => item.id === 'assistant');
  if (!tile) return { label, ...UNKNOWN };
  const serving = tile.statusTone === 'success';
  const tone = (['success', 'warning', 'danger'] as const).find((item) => item === tile.statusTone);
  return { label, value: tile.status, tone, sub: serving ? 'Pour les fonctions activées' : 'Aucune donnée n’est envoyée' };
}
/** Set: a provider with its two models and its two prices, and its address for a provider compatible with OpenAI. */
export function providerFigure(section: SettingsSection | undefined): Figure {
  const label = 'Fournisseur';
  if (!section) return { label, ...UNKNOWN };
  const fields = new Map(section.blocks.flatMap((block) => block.fields).map((field) => [field.id, field.value.trim()]));
  const provider = fields.get('provider') ?? '';
  if (!provider) return { label, value: 'À régler', tone: 'warning', sub: 'Fournisseur à choisir' };
  const missing = [
    provider === 'Compatible OpenAI' && !fields.get('base-url') ? 'adresse' : null,
    !fields.get('fast') || !fields.get('advanced') ? 'modèles' : null,
    !fields.get('price-input') || !fields.get('price-output') ? 'prix' : null,
  ].filter((part) => part !== null);
  if (missing.length === 0) return { label, value: 'Réglé', tone: 'success', sub: provider };
  const list = missing.length > 1 ? `${missing.slice(0, -1).join(', ')} et ${missing.at(-1)}` : missing[0]!;
  return { label, value: 'À régler', tone: 'warning', sub: `${list.charAt(0).toUpperCase()}${list.slice(1)} à compléter` };
}
export function budgetFigure(budget: number | null, journal: AiJournal | undefined): Figure {
  const label = 'Budget du mois';
  if (!journal) return { label, value: '—', sub: 'Consommation indisponible' };
  const spent = journal.monthSpentMicro;
  if (budget === null) return { label, value: budgetEuros(spent), sub: 'Consommés ce mois · budget à corriger' };
  if (budget === 0) return { label, value: budgetEuros(spent), sub: 'Budget à 0 € : fonctions en pause', tone: 'danger' };
  const use = budgetUse(budget, spent);
  return {
    label,
    value: `${use.shown} %`,
    tone: use.tone === 'success' ? undefined : use.tone,
    sub: `${budgetEuros(spent)} consommés sur ${budgetEuros(budget)}${use.note ? ` : ${use.note}` : ''}`,
  };
}

const DECISIONS: Record<AiJournalEntry['decision'], Tone> = {
  PENDING: 'neutral',
  ACCEPTED: 'success',
  MODIFIED: 'info',
  IGNORED: 'neutral',
  REPORTED: 'warning',
};
const OUTCOMES: Record<Exclude<AiJournalEntry['outcome'], 'SUGGESTED'>, Tone> = { REFUSED_BY_GUARD: 'warning', FAILED: 'danger', OVER_BUDGET: 'warning' };
export const decisionOf = ({ outcome, decision }: AiJournalEntry): { label: string; tone: Tone } =>
  outcome === 'SUGGESTED' ? { label: AI_DECISION_LABELS[decision], tone: DECISIONS[decision] } : { label: AI_OUTCOME_LABELS[outcome], tone: OUTCOMES[outcome] };
/** « 82 % acceptées telles quelles », « 13 % modifiées »… over the last 30 days; nothing before a first decision. */
export function journalSummary({ last30Days: days }: AiJournal): { label: string; tone: Tone }[] {
  const decided = days.accepted + days.modified + days.ignored;
  if (decided === 0 && days.reported === 0) return [];
  const share = (part: number, words: string, tone: Tone) => ({ label: `${Math.round((part * 100) / decided)} % ${words}`, tone });
  return [
    ...(decided
      ? [
          share(days.accepted, 'acceptées telles quelles', DECISIONS.ACCEPTED),
          share(days.modified, 'modifiées', DECISIONS.MODIFIED),
          share(days.ignored, 'ignorées', DECISIONS.IGNORED),
        ]
      : []),
    { label: `${days.reported} ${days.reported > 1 ? 'signalements' : 'signalement'}`, tone: DECISIONS.REPORTED },
  ];
}
