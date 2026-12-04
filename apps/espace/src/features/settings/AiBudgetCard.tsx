import { AI_JOURNAL_PAGE, aiBudgetMicro, aiJournal, canAccessTechnicalSettings, type SettingsSection } from '@legarec/contracts';
import { Carte, Champ, Progression, Reglage } from '@legarec/ui';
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

const euros = (micro: number) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: micro % 1_000_000 ? 2 : 0 }).format(micro / 1_000_000);
/** « 40 € » as typed: the bare number in the field, the euro sign beside it. */
const bare = (value: string) => value.replace(/[\s\u00a0\u202f\u20ac]/gu, '');

/**
 * Paramètres › Assistant IA › Fournisseur et budget (03/12/2026): the budget typed as an amount in euros, and what this
 * month has cost so far beside it, warned from 80 % as the Director is. What is saved stays « 40 € ».
 */
export function AiBudgetCard({ block, valueOf, problems, disabled, onChange }: AiBudgetCardProps) {
  const user = useCurrentUser();
  // The same page of the journal as the card below: one request for both.
  const { data } = useApi(aiJournal, `/ai/journal?page=1&size=${AI_JOURNAL_PAGE}`, { enabled: canAccessTechnicalSettings(user) });
  return (
    <Carte title={block.title} description={block.description} padding="none">
      {block.fields.map((field, index) => {
        const current = valueOf(field.id, field.value);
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
        const share = budget && spent !== undefined ? (spent * 100) / budget : null;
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
                {share !== null && (
                  <Progression
                    value={share}
                    label="Part du budget consommée ce mois"
                    tone={share >= 100 ? 'danger' : share >= 80 ? 'warning' : 'success'}
                  />
                )}
                <span className={css.hoursText}>
                  {euros(spent)} consommés ce mois
                  {share !== null && ` sur ${euros(budget!)} (${Math.min(Math.round(share), 999)} %)`}
                  {share !== null && share >= 100 ? ' : fonctions en pause jusqu’au mois prochain.' : share !== null && share >= 80 ? ' : seuil d’alerte atteint.' : '.'}
                </span>
              </div>
            )}
          </Reglage>
        );
      })}
    </Carte>
  );
}
