import { SERVICE_STATUS_IDS, type ServiceState, type ServiceStateReason, type ServiceStatus, type ServiceStatusId } from '@legarec/contracts';
import { aiSetup } from '../../ai/provider';
import type { ServiceSetup } from '../settings/services';

/** How a task of a provider last settled within the hour (`app.services_status()`): null, it worked. */
type Trouble = 'KEY_REFUSED' | 'BUSY' | 'FAILING' | null;

/** What `app.services_status()` says, for any member of the team: booleans and closed codes. */
export interface StatusFacts {
  resend_key: boolean;
  letters_key: boolean;
  sms_key: boolean;
  ovh_keys: boolean;
  telephony_keys: boolean;
  telephony_address: boolean;
  hunter_key: boolean;
  ai_key: boolean;
  tasks_waiting: boolean;
  emails_trouble: Trouble;
  letters_trouble: Trouble;
  sms_trouble: Trouble;
  mailboxes_trouble: Trouble;
  checks_trouble: Trouble;
  /** The last call of the assistant within the hour: failed, or the budget of the month was spent. */
  ai_trouble: 'FAILING' | 'LIMIT' | null;
  mailbox_failed: boolean;
  mailbox_not_read: boolean;
  telephony_silent: boolean;
  files_waiting: boolean;
  antivirus_silent: boolean;
}

export interface StatusInput {
  production: boolean;
  services: ServiceSetup;
  /** « Production » chosen by the Director for the letters (Paramètres › Cabinet). */
  lettersChosen: boolean;
  /** The verifications of the month by Hunter.io. */
  checks: { used: number; exhausted: boolean };
  facts: StatusFacts;
}

type Said = Omit<ServiceStatus, 'id'>;
const said = (state: ServiceState, reason: ServiceStateReason | null = null): Said => ({ state, reason });
const OK = said('OPERATIONAL');
const TROUBLE: Record<Exclude<Trouble, null>, ServiceStateReason> = { KEY_REFUSED: 'KEY_REFUSED', BUSY: 'PROVIDER_BUSY', FAILING: 'PROVIDER_FAILING' };
const trouble = (found: Trouble): Said | null => (found ? said('INCIDENT', TROUBLE[found]) : null);
/** A provider reached only from the production server, once its mode says « Production ». */
const simulated = (production: boolean, real: boolean): Said | null =>
  !production ? said('SIMULATED', 'TEST_SERVER') : real ? null : said('SIMULATED', 'NOT_IN_PRODUCTION');

/**
 * « État des services » (13/12/2026): the state of each service, from its mode as the worker reads it and from what the
 * database recorded. The first reason that holds is said: simulated, then what is missing, then what failed.
 */
export function servicesStatusOf({ production, services, lettersChosen, checks, facts }: StatusInput): ServiceStatus[] {
  const states: Record<ServiceStatusId, () => Said> = {
    // The API answers; the worker is known to be away when a task due for 5 minutes waits.
    APP: () => (facts.tasks_waiting ? said('INCIDENT', 'TASKS_WAITING') : OK),
    EMAILS: () => simulated(production, services.resend) ?? (facts.resend_key ? null : said('NOT_CONFIGURED', 'NO_KEY')) ?? trouble(facts.emails_trouble) ?? OK,
    // The boxes are read and written with their own password: without the keys of the API, only their management stops.
    MAILBOXES: () =>
      simulated(production, services.ovh) ??
      (facts.mailbox_failed ? said('INCIDENT', 'MAILBOX_FAILED') : null) ??
      (facts.mailbox_not_read ? said('INCIDENT', 'MAILBOX_NOT_READ') : null) ??
      trouble(facts.mailboxes_trouble) ??
      (facts.ovh_keys ? OK : said('NOT_CONFIGURED', 'NO_KEY')),
    SMS: () => simulated(production, services.sms) ?? (facts.sms_key ? null : said('NOT_CONFIGURED', 'NO_KEY')) ?? trouble(facts.sms_trouble) ?? OK,
    TELEPHONY: () =>
      simulated(production, services.telephony) ??
      (facts.telephony_keys ? null : said('NOT_CONFIGURED', 'NO_KEY')) ??
      (facts.telephony_address ? null : said('NOT_CONFIGURED', 'NO_ADDRESS')) ??
      (facts.telephony_silent ? said('INCIDENT', 'TELEPHONY_SILENT') : OK),
    // Real only with the server in « Production » and the choice of the Director, with the `live_` key.
    LETTERS: () =>
      simulated(production, services.letters) ??
      (lettersChosen ? null : said('SIMULATED', 'DIRECTOR_CHOICE')) ??
      (facts.letters_key ? null : said('NOT_CONFIGURED', 'NO_KEY')) ??
      trouble(facts.letters_trouble) ??
      OK,
    EMAIL_CHECKS: () =>
      simulated(production, services.emailChecks.real) ??
      (facts.hunter_key ? null : said('NOT_CONFIGURED', 'NO_KEY')) ??
      (checks.exhausted || checks.used >= services.emailChecks.monthly ? said('OFF', 'MONTH_LIMIT') : null) ??
      trouble(facts.checks_trouble) ??
      OK,
    // The assistant may call its provider from any server; « Simulé (hors production) » never leaves it.
    AI: () => {
      if (services.ai.AI_ENABLED !== 'true') return said('OFF', 'TURNED_OFF');
      if (!aiSetup(services.ai)) return said('NOT_CONFIGURED', 'SETTINGS_INCOMPLETE');
      if (services.ai.AI_PROVIDER === 'simulated') return said('SIMULATED', 'SIMULATED_ANSWERS');
      if (!facts.ai_key) return said('NOT_CONFIGURED', 'NO_KEY');
      if (facts.ai_trouble === 'LIMIT') return said('OFF', 'MONTH_LIMIT');
      return facts.ai_trouble === 'FAILING' ? said('INCIDENT', 'PROVIDER_FAILING') : OK;
    },
    // Only the worker knows clamd: what it left behind says whether it answers.
    ANTIVIRUS: () =>
      !production
        ? said('SIMULATED', 'TEST_SERVER')
        : facts.files_waiting
          ? said('INCIDENT', 'FILES_WAITING')
          : facts.antivirus_silent
            ? said('INCIDENT', 'ANTIVIRUS_SILENT')
            : OK,
  };
  return SERVICE_STATUS_IDS.map((id) => ({ id, ...states[id]() }));
}
