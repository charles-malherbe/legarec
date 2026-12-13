import {
  canAccessTechnicalSettings,
  SERVICE_STATE_LABELS,
  SERVICE_STATE_REASONS,
  SERVICE_STATUS_LABELS,
  servicesStatus,
  type ServiceState,
  type ServiceStatusId,
} from '@legarec/contracts';
import { Carte, EtatListe, Statut, type Tone } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../../app/api';
import { useCurrentUser } from '../../app/session';
import css from './Help.module.css';

/** The anchor of the card: « État des services » of the error page leads to it. */
export const SERVICES_STATUS_ANCHOR = 'etat-des-services';
const KEY = ['/services-status'];
const EVERY = 60_000;
const TONES: Record<ServiceState, Tone> = { OPERATIONAL: 'success', SIMULATED: 'info', NOT_CONFIGURED: 'warning', INCIDENT: 'danger', OFF: 'neutral' };
/** Where each service is set in Paramètres techniques, for the Director and the Developer. */
const SECTIONS: Partial<Record<ServiceStatusId, string>> = {
  EMAILS: 'emails',
  MAILBOXES: 'boites',
  SMS: 'smspartner',
  TELEPHONY: 'telephonie',
  LETTERS: 'courriers',
  EMAIL_CHECKS: 'verification',
  AI: 'assistant',
};
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });

/**
 * « État des services » of the help page (13/12/2026): what the API knows of each service, read again every minute and
 * when the page comes back to the front. Unread, it says so: never a state it does not know.
 */
export function ServicesStatusCard() {
  const user = useCurrentUser();
  const client = useQueryClient();
  const { data, isError, refetch } = useQuery({
    queryKey: KEY,
    // Read again by the clock: not an action of the person, it keeps no session alive.
    queryFn: () => api(servicesStatus, '/services-status', { background: client.getQueryData(KEY) !== undefined }),
    refetchInterval: EVERY,
    refetchOnWindowFocus: true,
  });
  const settings = canAccessTechnicalSettings(user);
  const shown = isError ? undefined : data;
  return (
    <div id={SERVICES_STATUS_ANCHOR}>
      <Carte title="État des services" footer={shown && <span className={layout.hint}>Vérifié à {timeOf(shown.checkedAt)}</span>}>
        {isError ? (
          <EtatListe kind="error" compact title="État indisponible" text="Réessayez dans un instant." onAction={() => void refetch()} />
        ) : !shown ? (
          <EtatListe kind="loading" compact count={5} />
        ) : (
          <dl className={`${layout.facts} ${css.services}`}>
            {shown.services.map(({ id, state, reason }) => {
              const section = settings ? SECTIONS[id] : undefined;
              return (
                <div key={id}>
                  <dt>
                    {section ? (
                      <Link className={layout.link} to={`/parametres/techniques/${section}`}>
                        {SERVICE_STATUS_LABELS[id]}
                      </Link>
                    ) : (
                      SERVICE_STATUS_LABELS[id]
                    )}
                  </dt>
                  <dd>
                    <Statut label={SERVICE_STATE_LABELS[state]} tone={TONES[state]} />
                  </dd>
                  {reason && <dd className={css.reason}>{SERVICE_STATE_REASONS[reason]}</dd>}
                </div>
              );
            })}
          </dl>
        )}
      </Carte>
    </div>
  );
}
