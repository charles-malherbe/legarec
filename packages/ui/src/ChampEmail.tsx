import { emailCheckBody, type EmailCheck } from '@legarec/contracts';
import { useRef, useState } from 'react';
import { Bouton } from './Bouton';
import { Champ, type ChampProps } from './Champ';
import css from './ChampEmail.module.css';
import { Icone } from './Icone';

export interface ChampEmailProps extends Omit<ChampProps, 'type'> {
  /** Asks about the address once typed; `null` or `UNKNOWN`: nothing is said. Without it, a plain field. */
  check?: (email: string) => Promise<EmailCheck | null>;
  /** Also says what is right, and how far it was looked at: for the team. The portals only hear of a problem. */
  detailed?: boolean;
}

const PROBLEMS: Partial<Record<EmailCheck['verdict'], string>> = {
  NO_MAIL: 'Ce domaine ne reçoit pas d’e-mails : vérifiez l’adresse.',
  REFUSED: 'Le serveur de messagerie refuse cette adresse : vérifiez-la.',
  DISPOSABLE: 'Adresse jetable : elle peut cesser de fonctionner.',
};
const FINE: Partial<Record<EmailCheck['verdict'], string>> = {
  DELIVERABLE: 'Adresse acceptée par son serveur de messagerie.',
  DOMAIN_OK: 'Ce domaine reçoit des e-mails. La boîte elle-même n’est pas vérifiée.',
};

/**
 * An e-mail address, checked when the field is left (19/12/2026): its domain receives mail, it is not a throwaway one, and
 * the domain probably meant is offered. It advises and never blocks: what `error` says stays the only refusal.
 */
export function ChampEmail({ check, detailed, ...field }: ChampEmailProps) {
  const [known, setKnown] = useState<{ email: string; answer: EmailCheck | null } | null>(null);
  const asked = useRef('');
  const email = field.value.trim();
  const ask = async (address: string) => {
    if (!check || field.readOnly || field.disabled || asked.current === address) return;
    if (!emailCheckBody.safeParse({ email: address }).success) return;
    asked.current = address;
    const answer = await check(address);
    // Another address has been typed and asked since: the older answer is dropped.
    if (asked.current !== address) return;
    setKnown({ email: address, answer });
    // Nothing was learnt: the same address may be asked again.
    if (!answer) asked.current = '';
  };
  const answer = !field.error && known?.email === email ? known.answer : null;
  const problem = answer ? PROBLEMS[answer.verdict] : undefined;
  const suggestion = answer?.suggestion ?? null;
  const fine = answer && detailed && !suggestion ? FINE[answer.verdict] : undefined;
  return (
    <div className={css.root} style={field.layout}>
      <Champ
        {...field}
        layout={undefined}
        type="email"
        onBlur={() => {
          field.onBlur?.();
          void ask(email);
        }}
      />
      {check && (
        // Always there, empty at first: a live region is announced only if it exists before its text changes.
        <div aria-live="polite" className={css.advice} data-tone={problem || suggestion ? 'warning' : undefined}>
          {(problem ?? (suggestion ? undefined : fine)) && (
            <span className={css.line}>
              <Icone icon={problem ? 'alert' : 'check-circle'} size={14} />
              {problem ?? fine}
            </span>
          )}
          {suggestion && (
            <span className={css.line}>
              <span>
                Vouliez-vous dire <strong>{suggestion}</strong> ?
              </span>
              <Bouton
                variant="link"
                size="sm"
                label="Corriger"
                ariaLabel={`Corriger en ${suggestion}`}
                onPress={() => {
                  field.onChange?.(suggestion);
                  void ask(suggestion);
                }}
              />
            </span>
          )}
        </div>
      )}
    </div>
  );
}
