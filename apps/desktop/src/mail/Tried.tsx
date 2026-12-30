import { Icone } from '@legarec/ui';
import type { Tried } from '../native/bridge';
import css from './OwnMailbox.module.css';
import { troubleText } from './providers';

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
export const isGood = ({ imap, smtp }: Tried) => !imap && !smtp;

/** « Tester la connexion » (26/12/2026, request of the user): what each server answered, one line for each. */
export function TriedServers({ tried }: { tried: Tried }) {
  const servers = [
    ['Réception (IMAP)', tried.imap],
    ['Envoi (SMTP)', tried.smtp],
  ] as const;
  return (
    <div role="status" aria-label="Résultat du test">
      <ul className={css.tried}>
        {servers.map(([name, trouble]) => (
          <li key={name} data-tone={trouble ? 'danger' : 'success'}>
            <Icone icon={trouble ? 'alert' : 'check-circle'} size={18} />
            <span>
              <strong>{name}</strong> : {trouble ? lower(troubleText(trouble)) : 'connexion réussie.'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
