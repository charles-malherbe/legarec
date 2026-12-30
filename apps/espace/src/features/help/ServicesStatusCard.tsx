import {
  canAccessTechnicalSettings,
  SERVICE_STATE_LABELS,
  SERVICE_STATE_REASONS,
  SERVICE_STATUS_LABELS,
  servicesStatus,
  type ServiceState,
  type ServiceStatus,
  type ServiceStatusId,
} from '@legarec/contracts';
import { Alerte, Badge, Carte, EtatListe, Icone, lignesEgales, type AlerteProps, type IconName } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef } from 'react';
import { Link } from 'react-router';
import { api } from '../../app/api';
import { useCurrentUser } from '../../app/session';
import css from './ServicesStatusCard.module.css';

/** The anchor of the card: « État des services » of the error page leads to it. */
export const SERVICES_STATUS_ANCHOR = 'etat-des-services';
const KEY = ['/services-status'];
const EVERY = 60_000;
/** The tone and the icon of each state, from the most to the least urgent: never its colour alone. */
export const SERVICE_STATE_TONES: Record<ServiceState, { tone: NonNullable<AlerteProps['tone']>; icon: IconName; one: string; many: string }> = {
  INCIDENT: { tone: 'danger', icon: 'x-circle', one: 'en incident', many: 'en incident' },
  NOT_CONFIGURED: { tone: 'warning', icon: 'alert', one: 'non configuré', many: 'non configurés' },
  SIMULATED: { tone: 'info', icon: 'info', one: 'simulé', many: 'simulés' },
  OFF: { tone: 'neutral', icon: 'pause', one: 'coupé', many: 'coupés' },
  OPERATIONAL: { tone: 'success', icon: 'check-circle', one: 'en service', many: 'en service' },
};
const URGENCY = Object.keys(SERVICE_STATE_TONES) as ServiceState[];
const FAMILIES = ['Application', 'Messages', 'Courriers', 'Outils'] as const;
/**
 * Each service: its family, its icon and, for the Director and the Developer, its section of Paramètres techniques. In
 * the order of the card within each family; a service added to the contracts must find its place here (typed).
 */
const PLACES: Record<ServiceStatusId, { family: (typeof FAMILIES)[number]; icon: IconName; section?: string }> = {
  APP: { family: 'Application', icon: 'layers' },
  EMAILS: { family: 'Messages', icon: 'mail', section: 'emails' },
  SMS: { family: 'Messages', icon: 'sms', section: 'smspartner' },
  MAILBOXES: { family: 'Messages', icon: 'send', section: 'boites' },
  TELEPHONY: { family: 'Messages', icon: 'phone', section: 'telephonie' },
  LETTERS: { family: 'Courriers', icon: 'file', section: 'courriers' },
  AI: { family: 'Outils', icon: 'sparkle', section: 'assistant' },
  ANTIVIRUS: { family: 'Outils', icon: 'shield' },
};
const ORDER = Object.keys(PLACES) as ServiceStatusId[];
/** What must be dealt with comes first in its family: an incident, then what is not set; the others keep their place. */
const rank = ({ id, state }: ServiceStatus) => (state === 'INCIDENT' ? 0 : state === 'NOT_CONFIGURED' ? 1 : 2) * ORDER.length + ORDER.indexOf(id);
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const said = (state: ServiceState, count: number) => (count > 1 ? SERVICE_STATE_TONES[state].many : SERVICE_STATE_TONES[state].one);

/**
 * The summary at the head of the card: the most urgent state, with the names of the services to deal with (three at most),
 * then the count of the others. « Tous les services sont en service » only when each one is.
 */
function summaryOf(services: ServiceStatus[]): { state: ServiceState; title: string; text?: string } | null {
  const groups = URGENCY.map((state) => ({
    state,
    names: services.filter((item) => item.state === state).map((item) => SERVICE_STATUS_LABELS[item.id]),
  })).filter((group) => group.names.length > 0);
  const [first, ...others] = groups;
  if (!first) return null;
  if (first.state === 'OPERATIONAL') return { state: 'OPERATIONAL', title: 'Tous les services sont en service' };
  const count = first.names.length;
  const named = (first.state === 'INCIDENT' || first.state === 'NOT_CONFIGURED') && count <= 3;
  return {
    state: first.state,
    title: `${count} service${count > 1 ? 's' : ''} ${said(first.state, count)}${named ? ` : ${first.names.join(', ')}` : ''}`,
    text: others.map((group) => `${group.names.length} ${said(group.state, group.names.length)}`).join(' · '),
  };
}

/**
 * « État des services » of the help page (13/12/2026): what the API knows of each service, read again every minute, when
 * the page comes back to the front, and on « Actualiser ». A summary first, then the services by family. Unread, it says
 * so: never a state it does not know.
 */
export function ServicesStatusCard() {
  const user = useCurrentUser();
  const client = useQueryClient();
  const titles = useId();
  // « Actualiser » is an action of the person; the clock and the return to the page are not, and keep no session alive.
  const asked = useRef(false);
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: KEY,
    queryFn: () => {
      const background = client.getQueryData(KEY) !== undefined && !asked.current;
      asked.current = false;
      return api(servicesStatus, '/services-status', { background });
    },
    refetchInterval: EVERY,
    refetchOnWindowFocus: true,
  });
  const settings = canAccessTechnicalSettings(user);
  const shown = isError ? undefined : data;
  const summary = shown && summaryOf(shown.services);
  return (
    <div id={SERVICES_STATUS_ANCHOR}>
      {/* « Vérifié à … » under the title, « Actualiser » beside it, turning while the state is read again. */}
      <Carte
        title="État des services"
        description={shown && `Vérifié à ${timeOf(shown.checkedAt)}`}
        actionLabel={shown && 'Actualiser'}
        actionIcon="refresh"
        actionVariant="link"
        actionLoading={isFetching}
        onAction={() => {
          asked.current = true;
          void refetch();
        }}
      >
        {isError ? (
          <EtatListe kind="error" compact title="État indisponible" text="Réessayez dans un instant." onAction={() => void refetch()} />
        ) : !shown ? (
          <EtatListe kind="loading" compact count={5} />
        ) : (
          <div className={css.body}>
            {summary && (
              <Alerte
                compact
                tone={SERVICE_STATE_TONES[summary.state].tone}
                icon={SERVICE_STATE_TONES[summary.state].icon}
                title={summary.title}
                text={summary.text || undefined}
              />
            )}
            {FAMILIES.map((family) => {
              const services = shown.services.filter((item) => PLACES[item.id].family === family).sort((a, b) => rank(a) - rank(b));
              if (services.length === 0) return null;
              const heading = `${titles}-${family}`;
              return (
                <div key={family}>
                  <h3 id={heading} className={css.familyTitle}>
                    {family}
                  </h3>
                  <ul ref={lignesEgales} aria-labelledby={heading} className={css.list}>
                    {services.map(({ id, state, reason }) => {
                      const { icon, section } = PLACES[id];
                      return (
                        <li key={id} className={css.service}>
                          <span className={css.icon}>
                            <Icone icon={icon} size={16} />
                          </span>
                          <span className={css.main}>
                            <span className={css.name}>
                              {settings && section ? (
                                <Link className={layout.link} to={`/parametres/techniques/${section}`}>
                                  {SERVICE_STATUS_LABELS[id]}
                                </Link>
                              ) : (
                                SERVICE_STATUS_LABELS[id]
                              )}
                            </span>
                            <span className={css.state}>
                              <Badge label={SERVICE_STATE_LABELS[state]} tone={SERVICE_STATE_TONES[state].tone} icon={SERVICE_STATE_TONES[state].icon} />
                            </span>
                            {/* A reason only for a service that is not simply in service. */}
                            {reason && state !== 'OPERATIONAL' && <span className={css.reason}>{SERVICE_STATE_REASONS[reason]}</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </Carte>
    </div>
  );
}
