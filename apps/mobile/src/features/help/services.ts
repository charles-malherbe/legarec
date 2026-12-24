import { SERVICE_STATUS_LABELS, type ServiceState, type ServiceStatus, type ServiceStatusId } from '@legarec/contracts';
import type { IconName } from '../../ui/icons';
import type { Tone } from '../../ui/theme';

/** The tone of each state, from the most to the least urgent: its words are always beside it. */
export const STATE_TONES: Record<ServiceState, { tone: Tone; one: string; many: string }> = {
  INCIDENT: { tone: 'danger', one: 'en incident', many: 'en incident' },
  NOT_CONFIGURED: { tone: 'warning', one: 'non configuré', many: 'non configurés' },
  SIMULATED: { tone: 'info', one: 'simulé', many: 'simulés' },
  OFF: { tone: 'neutral', one: 'coupé', many: 'coupés' },
  OPERATIONAL: { tone: 'success', one: 'en service', many: 'en service' },
};
const URGENCY = Object.keys(STATE_TONES) as ServiceState[];
const FAMILIES = ['Application', 'Messages', 'Courriers', 'Outils'] as const;
/** Its family, its icon and, for who may open it, its section of Paramètres techniques. */
export const PLACES: Record<ServiceStatusId, { family: (typeof FAMILIES)[number]; icon: IconName; section?: string }> = {
  APP: { family: 'Application', icon: 'home' },
  EMAILS: { family: 'Messages', icon: 'mail', section: 'emails' },
  SMS: { family: 'Messages', icon: 'message', section: 'smspartner' },
  MAILBOXES: { family: 'Messages', icon: 'send', section: 'boites' },
  TELEPHONY: { family: 'Messages', icon: 'phone', section: 'telephonie' },
  LETTERS: { family: 'Courriers', icon: 'file', section: 'courriers' },
  AI: { family: 'Outils', icon: 'sparkle', section: 'assistant' },
  ANTIVIRUS: { family: 'Outils', icon: 'shield' },
};
const ORDER = Object.keys(PLACES) as ServiceStatusId[];
/** What must be dealt with comes first in its family; the others keep their place. */
const rank = ({ id, state }: ServiceStatus) => (state === 'INCIDENT' ? 0 : state === 'NOT_CONFIGURED' ? 1 : 2) * ORDER.length + ORDER.indexOf(id);
export const byFamily = (services: ServiceStatus[]) =>
  FAMILIES.map((family) => ({ family, services: services.filter((item) => PLACES[item.id].family === family).sort((a, b) => rank(a) - rank(b)) })).filter(
    (group) => group.services.length > 0,
  );

const said = (state: ServiceState, count: number) => (count > 1 ? STATE_TONES[state].many : STATE_TONES[state].one);
/** The most urgent state, with the names of the services to deal with (three at most), then the count of the others. */
export function summaryOf(services: ServiceStatus[]): { tone: Tone; title: string; text: string } | null {
  const groups = URGENCY.map((state) => ({
    state,
    names: services.filter((item) => item.state === state).map((item) => SERVICE_STATUS_LABELS[item.id]),
  })).filter((group) => group.names.length > 0);
  const [first, ...others] = groups;
  if (!first) return null;
  const { tone } = STATE_TONES[first.state];
  if (first.state === 'OPERATIONAL') return { tone, title: 'Tous les services sont en service', text: '' };
  const count = first.names.length;
  const named = (first.state === 'INCIDENT' || first.state === 'NOT_CONFIGURED') && count <= 3;
  return {
    tone,
    title: `${count} service${count > 1 ? 's' : ''} ${said(first.state, count)}${named ? ` : ${first.names.join(', ')}` : ''}`,
    text: others.map((group) => `${group.names.length} ${said(group.state, group.names.length)}`).join(' · '),
  };
}
