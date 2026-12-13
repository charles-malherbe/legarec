import { AI_JOURNAL_PAGE, aiBudgetMicro, aiJournal, canAccessTechnicalSettings, type SettingsSection } from '@legarec/contracts';
import { Bouton, Carte, Champ, Progression, Reglage } from '@legarec/ui';
import { useApi } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import css from './Settings.module.css';

type Block = SettingsSection['blocks'][number];
export interface AiBudgetCardProps {
  block: Block;
  valueOf: (fieldId: string, saved: string) => string;
  problems: Record<string, string>;
  disabled: boolean;
  onChange: (fieldId: string, value: string) => void;
}

/** « 40 € », « 12,50 € »: an amount in millionths of a euro, as the budget is said. */
export const budgetEuros = (micro: number) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: micro % 1_000_000 ? 2 : 0 }).format(micro / 1_000_000);

/**
 * What the month has cost against a budget that is not zero (03/12/2026): its share, warned from 80 % as the Director is,
 * and paused from 100 %.
 */
export function budgetUse(budget: number, spent: number) {
  const share = (spent * 100) / budget;
  const tone = share >= 100 ? ('danger' as const) : share >= 80 ? ('warning' as const) : ('success' as const);
  const note = share >= 100 ? 'fonctions en pause jusqu’au mois prochain' : share >= 80 ? 'seuil d’alerte atteint' : null;
  return { share, shown: Math.min(Math.round(share), 999), tone, note };
}

/** « 40 € » as typed: the bare number in the field, the euro sign beside it. */
const bare = (value: string) => value.replace(/[\s\u00a0\u202f\u20ac]/gu, '');

/**
 * Paramètres › Assistant IA › Fournisseur et budget (03/12/2026): the budget typed as an amount in euros, and what this
 * month has cost so far beside it, warned from 80 % as the Director is. What is saved stays « 40 € ».
 */
export function AiBudgetCard({ block, valueOf, problems, disabled, onChange }: AiBudgetCardProps) {
  const user = useCurrentUser();
  const technical = canAccessTechnicalSettings(user);
  // The same page of the journal as the card below: one request for both.
  const { data } = useApi(aiJournal, `/ai/journal?page=1&size=${AI_JOURNAL_PAGE}`, { enabled: technical });
  return (
    <Carte title={block.title} description={block.description} padding="none">
      {block.fields.map((field, index) => {
        const current = valueOf(field.id, field.value);
        // « Choisis dans Paramètres techniques › Assistant IA » leads there, for whoever may open it (13/12/2026).
        if (field.id === 'models' && field.kind === 'value' && technical)
          return (
            <Reglage key={field.id} first={index === 0} kind="custom" label={field.label} description={field.description}>
              <Bouton variant="link" size="sm" label={field.value} href="/parametres/techniques/assistant" />
            </Reglage>
          );
        if (field.id !== 'budget')
          return (
            <Reglage
              key={field.id}
              first={index === 0}
              kind={field.kind}
              label={field.label}
              description={field.description}
              value={current}
              options={field.options}
              narrow={field.kind === 'select'}
              disabled={disabled}
              error={problems[field.id]}
              onChange={(next) => onChange(field.id, next)}
            />
          );
        const budget = aiBudgetMicro(current);
        const spent = data?.monthSpentMicro;
        const use = budget && spent !== undefined ? budgetUse(budget, spent) : null;
        const cap = use && budget ? ` sur ${budgetEuros(budget)} (${use.shown} %)` : '';
        return (
          <Reglage key={field.id} first={index === 0} kind="custom" label={field.label} description={field.description} error={problems[field.id]} wide>
            <Champ
              label={field.label}
              hideLabel
              inputMode="decimal"
              maxLength={9}
              suffix="€ par mois"
              placeholder="40"
              value={bare(current)}
              error={problems[field.id]}
              disabled={disabled}
              onChange={(next) => onChange(field.id, next.replace(/[^\d,.]/gu, ''))}
              onBlur={() => aiBudgetMicro(current) !== null && onChange(field.id, `${bare(current)} €`)}
            />
            {spent !== undefined && (
              <div className={css.budget}>
                {use && <Progression value={use.share} label="Part du budget consommée ce mois" tone={use.tone} size="md" />}
                <span className={css.hoursText}>
                  {budgetEuros(spent)} consommés ce mois{cap}
                  {use?.note ? ` : ${use.note}.` : '.'}
                </span>
              </div>
            )}
          </Reglage>
        );
      })}
    </Carte>
  );
}
