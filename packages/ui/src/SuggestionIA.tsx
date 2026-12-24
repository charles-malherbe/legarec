import type { ReactNode } from 'react';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import css from './SuggestionIA.module.css';
import type { LayoutProps } from './types';

export interface SuggestionIAProps extends LayoutProps {
  title: string;
  status?: 'proposed' | 'applied' | 'ignored';
  facts?: { k: string; v: string }[];
  /** `regular` for facts written as sentences (Synthèse du dossier); `bold` for short values (amount, date, result). */
  factWeight?: 'bold' | 'regular';
  applyLabel?: string;
  appliedText?: string;
  ignoredText?: string;
  note?: string;
  headerExtra?: ReactNode;
  /** A line under the title (when it was written, from what); `headerExtra` stays on the line of the title. */
  subtitle?: string;
  onApply?: () => void;
  onIgnore?: () => void;
  onUndo?: () => void;
  children?: ReactNode;
}

/** Never applies anything by itself: every change goes through a click. */
export function SuggestionIA({
  title,
  status = 'proposed',
  facts = [],
  factWeight = 'bold',
  applyLabel = 'Appliquer',
  appliedText = 'Suggestion appliquée.',
  ignoredText = 'Suggestion ignorée.',
  note = 'Proposé par l’IA, à vérifier',
  headerExtra,
  subtitle,
  onApply,
  onIgnore,
  onUndo,
  children,
  layout,
}: SuggestionIAProps) {
  return (
    <section aria-label={title} className={css.root} style={layout}>
      <div className={css.head}>
        <div className={css.lead}>
          <span className={css.icon}>
            <Icone icon="sparkle" size={16} />
          </span>
          <div className={css.heading}>
            <strong className={css.title}>{title}</strong>
            {subtitle && <p className={css.subtitle}>{subtitle}</p>}
          </div>
        </div>
        {headerExtra}
      </div>
      {status === 'ignored' ? (
        <p className={css.muted}>{ignoredText}</p>
      ) : (
        <>
          {children}
          {facts.length > 0 && (
            <dl className={css.facts} data-weight={factWeight}>
              {facts.map((fact) => (
                <div key={fact.k} className={css.fact}>
                  <dt>{fact.k}</dt>
                  <dd>
                    <TexteIdentifiants text={fact.v} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {status === 'proposed' && (onApply || onIgnore) && (
            <div className={css.actions}>
              {onApply && <Bouton variant="ai-solid" size="sm" label={applyLabel} onPress={onApply} />}
              {onIgnore && <Bouton size="sm" variant="ghost" label="Ignorer" onPress={onIgnore} />}
            </div>
          )}
          {status === 'applied' && (
            <div role="status" className={css.applied}>
              <span>{appliedText}</span>
              {onUndo && <Bouton size="sm" variant="ghost" label="Annuler" onPress={onUndo} />}
            </div>
          )}
        </>
      )}
      <p className={css.note}>
        <Icone icon="info" size={14} />
        <span>{note}</span>
      </p>
    </section>
  );
}
