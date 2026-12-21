import { SERVICE_STATUS_IDS, servicesStatus, TCX_LICENCES, type ServicesStatus, type ServiceStatus } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setServices, startApp, type TestApp } from '../../../test/app';
import { CONFIG } from '../../platform/config/config';
import { serviceSetup } from '../settings/services';
import { Vault } from '../vault/vault';
import { ServicesStatusController } from './services-status.controller';
import { servicesStatusOf, type StatusFacts, type StatusInput } from './services-status';

let test: TestApp;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
/** Every value of these tests that must never be answered: keys, their ciphers, the address of 3CX, mailboxes, files. */
const SECRETS: string[] = [];
const STAFF = {
  director: { kind: 'staff', role: 'DIRECTOR', delegations: [] },
  manager: { kind: 'staff', role: 'COLLECTION_MANAGER', delegations: [] },
  officerA: { kind: 'staff', role: 'CLAIMS_OFFICER', delegations: [] },
  developer: { kind: 'staff', role: 'DEVELOPER', delegations: ['TECHNICAL'] },
} as const;
const actorOf = (as: keyof typeof STAFF) => ({ ...STAFF[as], userId: test.s[as] });
/** The route as it answers on the production server, for one member of the team. */
const production = async (as: keyof typeof STAFF = 'officerA') => {
  const controller = new ServicesStatusController(test.pool, { ...test.app.get(CONFIG), NODE_ENV: 'production' });
  return servicesStatus.parse(await test.pool.run(actorOf(as), () => controller.status()));
};
const states = (answer: ServicesStatus) => Object.fromEntries(answer.services.map(({ id, state, reason }) => [id, reason ? `${state} ${reason}` : state]));
const key = async (name: string, value: string) => {
  const id = randomUUID();
  const cipher = new Vault(test.config).seal(id, value);
  SECRETS.push(value, cipher.toString('base64'), cipher.toString('hex'));
  await rows('INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, $2, $3)', [id, name, cipher]);
};
const setting = (name: string, value: string) =>
  rows(
    `INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = settings.version + 1`,
    [name, JSON.stringify(value), test.s.director],
  );
/** A task settled `ago` (`'5 minutes'`), done, or failed with its code. */
const settled = (queue: string, name: string, ago: string, failure: string | null = null) =>
  rows(
    `INSERT INTO outbox (queue, name, payload, actor_kind, published_at, done_at, failed_at, failure)
     VALUES ($1, $2, '{}', 'SYSTEM', now() - $3::interval, CASE WHEN $4::text IS NULL THEN now() - $3::interval END,
       CASE WHEN $4::text IS NOT NULL THEN now() - $3::interval END, $4)`,
    [queue, name, ago, failure],
  );
const assistant = (outcome: string, ago: string) =>
  rows(
    `INSERT INTO ai_report_comments (period, asked_by, outcome, input_summary, prompt_version, created_at)
     VALUES ('month', $1, $2, 'Commentaire du mois', 'rapport-v1', now() - $3::interval)`,
    [test.s.director, outcome, ago],
  );
const received = (ago: string) => {
  SECRETS.push('releve-bancaire-recu.pdf');
  return rows(
    `INSERT INTO documents (category, kind, title, original_name, storage_key, size_bytes, sha256, source, author_id, scan_status, created_at)
     VALUES ('EVIDENCE', 'PDF', 'Relevé reçu', 'releve-bancaire-recu.pdf', gen_random_uuid()::text, 10, repeat('0', 64), 'UPLOAD', $1, 'PENDING', now() - $2::interval)`,
    [test.s.officerA, ago],
  );
};

beforeAll(async () => {
  test = await startApp();
});
afterAll(() => test.stop());

describe('GET /staff/services-status', () => {
  it('answers every member of the team the same closed list, and nobody else', async () => {
    for (const as of ['director', 'manager', 'managerAlone', 'developer', 'developerAlone', 'officerA', 'officerB']) {
      const { status, body } = await test.call('GET', '/staff/services-status', { as });
      expect(status, as).toBe(200);
      const answer = servicesStatus.parse(body);
      expect(answer).toEqual(body);
      expect(Object.keys(body as object).sort()).toEqual(['checkedAt', 'services']);
      expect(answer.services.map((item) => Object.keys(item).sort())).toEqual(SERVICE_STATUS_IDS.map(() => ['id', 'reason', 'state']));
      expect(Math.abs(Date.parse(answer.checkedAt) - Date.now())).toBeLessThan(60_000);
      // The test server: nothing reaches a provider, and the assistant is off until it is set.
      expect(states(answer)).toEqual({
        APP: 'OPERATIONAL',
        EMAILS: 'SIMULATED TEST_SERVER',
        MAILBOXES: 'SIMULATED TEST_SERVER',
        SMS: 'SIMULATED TEST_SERVER',
        TELEPHONY: 'SIMULATED TEST_SERVER',
        LETTERS: 'SIMULATED TEST_SERVER',
        AI: 'OFF TURNED_OFF',
        ANTIVIRUS: 'SIMULATED TEST_SERVER',
      });
    }
    for (const as of ['partnerA', 'debtorA', 'service']) expect((await test.call('GET', '/staff/services-status', { as })).status, as).toBe(403);
    expect((await test.call('GET', '/staff/services-status')).status).toBe(401);
  });

  it('is counted by PostgreSQL for the team alone, from tables the team does not read', async () => {
    const facts = (as: Parameters<typeof test.pool.run>[0]) => test.pool.run(as, (tx) => tx.$queryRaw<StatusFacts[]>`SELECT * FROM app.services_status()`);
    expect(await facts(actorOf('officerA'))).toHaveLength(1);
    await expect(test.pool.run(actorOf('officerA'), (tx) => tx.$queryRaw`SELECT failure FROM outbox`)).rejects.toThrow(/denied/u);
    await expect(facts({ kind: 'partner', userId: test.s.partnerA, creditorId: test.s.creditorA })).rejects.toThrow();
    await expect(facts({ kind: 'debtor', debtorId: test.s.debtorA })).rejects.toThrow();
  });

  it('tells the truth on the production server, the same to every member of the team, with nothing secret in it', async () => {
    // Nothing set: every mode is the safe one.
    expect(states(await production())).toEqual({
      APP: 'OPERATIONAL',
      EMAILS: 'SIMULATED NOT_IN_PRODUCTION',
      MAILBOXES: 'SIMULATED NOT_IN_PRODUCTION',
      SMS: 'SIMULATED NOT_IN_PRODUCTION',
      TELEPHONY: 'SIMULATED NOT_IN_PRODUCTION',
      LETTERS: 'SIMULATED NOT_IN_PRODUCTION',
      AI: 'OFF TURNED_OFF',
      ANTIVIRUS: 'OPERATIONAL',
    });
    // « Production » everywhere, without a key: said, and the letters wait for the Director.
    await setServices(test.database, test.s.director, {
      RESEND_ENV: 'Production',
      OVH_ENV: 'Production',
      MYSENDINGBOX_ENV: 'Production',
      SMSPARTNER_ENV: 'Production',
      TCX_ENV: 'Production',
      AI_ENABLED: 'true',
      AI_PROVIDER: 'anthropic',
      IA_MODELE_RAPIDE: 'modele-rapide',
      IA_MODELE_AVANCE: 'modele-avance',
      AI_PRICE_INPUT: '1',
      AI_PRICE_OUTPUT: '2',
    });
    expect(states(await production())).toEqual({
      APP: 'OPERATIONAL',
      EMAILS: 'NOT_CONFIGURED NO_KEY',
      MAILBOXES: 'NOT_CONFIGURED NO_KEY',
      SMS: 'NOT_CONFIGURED NO_KEY',
      TELEPHONY: 'NOT_CONFIGURED NO_KEY',
      LETTERS: 'SIMULATED DIRECTOR_CHOICE',
      AI: 'NOT_CONFIGURED NO_KEY',
      ANTIVIRUS: 'OPERATIONAL',
    });
    // The keys of the vault, the address of 3CX and the choice of the Director: everything in service.
    for (const name of ['RESEND_API_KEY', 'MYSENDINGBOX_API_KEY', 'SMSPARTNER_API_KEY', 'OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY'])
      await key(name, `cle-${name.toLowerCase()}-${randomUUID()}`);
    for (const name of ['TCX_API_CLIENT_ID', 'TCX_API_CLIENT_SECRET', 'IA_API_KEY']) await key(name, `cle-${name.toLowerCase()}-${randomUUID()}`);
    expect(states(await production())).toMatchObject({ TELEPHONY: 'NOT_CONFIGURED NO_ADDRESS', LETTERS: 'SIMULATED DIRECTOR_CHOICE' });
    SECRETS.push('https://standard-legarec.my3cx.example');
    await setting('technical.secrets.instance', 'https://standard-legarec.my3cx.example');
    await setting('firm.cabinet.letters', 'Production');
    const running = await production();
    expect(running.services).toEqual(SERVICE_STATUS_IDS.map((id) => ({ id, state: 'OPERATIONAL', reason: null })));
    // Told to a claims officer, who reads none of the keys of the vault.
    expect(await test.pool.run(actorOf('officerA'), (tx) => tx.$queryRaw`SELECT count(*)::int AS n FROM vault_secrets`)).toEqual([{ n: 0 }]);

    // What the database recorded: a task waiting for 10 minutes (the worker is away), the last ones of each provider.
    await rows(
      "INSERT INTO outbox (queue, name, payload, actor_kind, created_at) VALUES ('pdf', 'receipt-pdf', '{}', 'SYSTEM', now() - interval '10 minutes')",
    );
    await settled('reminders', 'case-reminder', '50 minutes');
    await settled('email', 'account-invitation', '5 minutes', 'PROVIDER_KEY_REFUSED');
    // Refused by the provider, then a letter posted: it works again.
    await settled('reminders', 'case-letter', '30 minutes', 'PROVIDER_BUSY');
    await settled('reminders', 'case-letter', '5 minutes');
    // One number refused is no incident; what failed two hours ago is forgotten.
    await settled('sms', 'case-sms', '2 hours', 'SMS_UNREACHABLE');
    await settled('sms', 'case-sms', '2 minutes', 'SMS_REFUSED');
    await assistant('SUGGESTED', '20 minutes');
    await assistant('FAILED', '2 minutes');
    SECRETS.push('compta@legarec.fr', 'recouvrement@legarec.fr');
    await rows("INSERT INTO mailboxes (address, kind, size_mb, ovh_state, ovh_error) VALUES ('compta@legarec.fr', 'FUNCTION', 5000, 'FAILED', 'REFUSED')");
    await rows("INSERT INTO extension_presence (extension, state, read_at) VALUES ('101', 'AVAILABLE', now() - interval '5 minutes')");
    await received('20 minutes');
    const incidents = {
      APP: 'INCIDENT TASKS_WAITING',
      EMAILS: 'INCIDENT KEY_REFUSED',
      MAILBOXES: 'INCIDENT MAILBOX_FAILED',
      SMS: 'OPERATIONAL',
      TELEPHONY: 'INCIDENT TELEPHONY_SILENT',
      LETTERS: 'OPERATIONAL',
      AI: 'INCIDENT PROVIDER_FAILING',
      ANTIVIRUS: 'INCIDENT FILES_WAITING',
    };
    for (const as of Object.keys(STAFF) as (keyof typeof STAFF)[]) {
      const answer = await production(as);
      expect(states(answer), as).toEqual(incidents);
      const text = JSON.stringify(answer);
      for (const secret of SECRETS) expect(text, as).not.toContain(secret);
      // Never what a provider or the worker said either: a reason of the closed list.
      expect(text).not.toMatch(/PROVIDER_KEY_REFUSED|SMS_REFUSED|Relevé/u);
    }

    // Then: the box no longer in error but no longer read, the provider of the SMS saturated, the budget
    // of the assistant spent, the files read but clamd silent today.
    await rows("UPDATE mailboxes SET ovh_state = 'DONE', ovh_error = NULL WHERE address = 'compta@legarec.fr'");
    await rows("UPDATE mailboxes SET last_synced_at = now() - interval '45 minutes' WHERE address = 'recouvrement@legarec.fr'");
    await settled('sms', 'case-sms', '1 minute', 'SMS_BUSY');
    await assistant('OVER_BUDGET', '1 minute');
    await rows("UPDATE documents SET scan_status = 'CLEAN', scanned_at = now() WHERE scan_status = 'PENDING'");
    await rows("INSERT INTO notifications (user_id, kind, actor_id, target_id, created_at) VALUES ($1, 'ANTIVIRUS_DOWN', $1, $1, now() - interval '3 hours')", [
      test.s.developer,
    ]);
    await rows('UPDATE outbox SET published_at = now() WHERE published_at IS NULL');
    await rows('UPDATE extension_presence SET read_at = now()');
    expect(states(await production('manager'))).toEqual({
      APP: 'OPERATIONAL',
      EMAILS: 'INCIDENT KEY_REFUSED',
      MAILBOXES: 'INCIDENT MAILBOX_NOT_READ',
      SMS: 'INCIDENT PROVIDER_BUSY',
      TELEPHONY: 'OPERATIONAL',
      LETTERS: 'OPERATIONAL',
      AI: 'OFF MONTH_LIMIT',
      ANTIVIRUS: 'INCIDENT ANTIVIRUS_SILENT',
    });
    // Read again within the half hour: the messages of the team failing at OVH are said in turn.
    await rows("UPDATE mailboxes SET last_synced_at = now() WHERE address = 'recouvrement@legarec.fr'");
    await settled('staff-email', 'staff-email', '1 minute', 'SMTP_REFUSED');
    expect(states(await production('director'))).toMatchObject({ MAILBOXES: 'INCIDENT PROVIDER_FAILING' });
  });
});

describe('the state of a service', () => {
  /** Everything in service on the production server: each test changes one thing. */
  const input = (change: (input: StatusInput) => void = () => undefined): StatusInput => {
    const services = serviceSetup(
      (name) =>
        ({
          'technical.emails.mode': 'Production',
          'technical.emails.ovh-mode': 'Production',
          'technical.courriers.mode': 'Production',
          'technical.smspartner.mode': 'Production',
          'technical.telephonie.mode': 'Production',
          'technical.assistant.enabled': true,
          'technical.assistant.provider': 'Anthropic',
          'technical.assistant.fast': 'modele-rapide',
          'technical.assistant.advanced': 'modele-avance',
          'technical.assistant.price-input': '1',
          'technical.assistant.price-output': '2',
        })[name],
      'production',
    );
    const facts: StatusFacts = {
      resend_key: true,
      letters_key: true,
      sms_key: true,
      ovh_keys: true,
      telephony_keys: true,
      telephony_address: true,
      ai_key: true,
      tasks_waiting: false,
      emails_trouble: null,
      letters_trouble: null,
      sms_trouble: null,
      mailboxes_trouble: null,
      ai_trouble: null,
      mailbox_failed: false,
      mailbox_not_read: false,
      telephony_silent: false,
      files_waiting: false,
      antivirus_silent: false,
    };
    const made: StatusInput = { production: true, services, lettersChosen: true, facts };
    change(made);
    return made;
  };
  const of = (id: ServiceStatus['id'], change?: (input: StatusInput) => void) => {
    const found = servicesStatusOf(input(change)).find((item) => item.id === id)!;
    return found.reason ? `${found.state} ${found.reason}` : found.state;
  };

  it('is in service when nothing says otherwise', () => {
    expect(servicesStatusOf(input()).every((item) => item.state === 'OPERATIONAL' && item.reason === null)).toBe(true);
  });

  it('says what is simulated before what is missing, and what is missing before what failed', () => {
    expect(
      of('EMAILS', (made) => {
        made.services.resend = false;
        made.facts.resend_key = false;
      }),
    ).toBe('SIMULATED NOT_IN_PRODUCTION');
    expect(
      of('EMAILS', (made) => {
        made.facts.resend_key = false;
        made.facts.emails_trouble = 'KEY_REFUSED';
      }),
    ).toBe('NOT_CONFIGURED NO_KEY');
    expect(
      of('LETTERS', (made) => {
        made.lettersChosen = false;
        made.facts.letters_key = false;
      }),
    ).toBe('SIMULATED DIRECTOR_CHOICE');
    expect(
      of('LETTERS', (made) => {
        made.facts.letters_trouble = 'BUSY';
      }),
    ).toBe('INCIDENT PROVIDER_BUSY');
    expect(
      of('SMS', (made) => {
        made.facts.sms_trouble = 'FAILING';
      }),
    ).toBe('INCIDENT PROVIDER_FAILING');
    expect(
      of('TELEPHONY', (made) => {
        made.facts.telephony_address = false;
        made.facts.telephony_silent = true;
      }),
    ).toBe('NOT_CONFIGURED NO_ADDRESS');
    // The boxes are read with their own password: their failures first, then the keys of the API of OVH.
    expect(
      of('MAILBOXES', (made) => {
        made.facts.ovh_keys = false;
        made.facts.mailbox_not_read = true;
      }),
    ).toBe('INCIDENT MAILBOX_NOT_READ');
    expect(
      of('MAILBOXES', (made) => {
        made.facts.ovh_keys = false;
      }),
    ).toBe('NOT_CONFIGURED NO_KEY');
  });

  it('says of 3CX with the licence of 4 extensions that it is in service, without its keys, address nor presence (19/12/2026)', () => {
    const withoutApi = (made: StatusInput) => {
      made.services.telephonyApi = false;
      made.facts.telephony_keys = false;
      made.facts.telephony_address = false;
      made.facts.telephony_silent = true;
    };
    expect(of('TELEPHONY', withoutApi)).toBe('OPERATIONAL NO_API_LICENCE');
    // Still simulated before anything else; with the API, a missing key is said as before.
    expect(
      of('TELEPHONY', (made) => {
        withoutApi(made);
        made.services.telephony = false;
      }),
    ).toBe('SIMULATED NOT_IN_PRODUCTION');
    expect(
      of('TELEPHONY', (made) => {
        made.facts.telephony_keys = false;
      }),
    ).toBe('NOT_CONFIGURED NO_KEY');
    // The licence is read from its setting: the one with the API until it is changed.
    expect(serviceSetup(() => undefined, 'production').telephonyApi).toBe(true);
    expect(serviceSetup((key) => (key === 'technical.telephonie.licence' ? TCX_LICENCES[1] : undefined), 'production').telephonyApi).toBe(false);
    expect(serviceSetup((key) => (key === 'technical.telephonie.licence' ? TCX_LICENCES[0] : undefined), 'test').telephonyApi).toBe(true);
  });

  it('says of the assistant whether it is off, incomplete, simulated or spent', () => {
    const ai = (change: Partial<StatusInput['services']['ai']>, production = true) =>
      of('AI', (made) => {
        made.production = production;
        made.services.ai = { ...made.services.ai, ...change };
      });
    expect(ai({ AI_ENABLED: undefined })).toBe('OFF TURNED_OFF');
    expect(ai({ IA_MODELE_AVANCE: undefined })).toBe('NOT_CONFIGURED SETTINGS_INCOMPLETE');
    // « Simulé (hors production) » answers outside production only.
    expect(ai({ AI_PROVIDER: 'simulated' })).toBe('NOT_CONFIGURED SETTINGS_INCOMPLETE');
    expect(ai({ NODE_ENV: 'test', AI_PROVIDER: 'simulated' }, false)).toBe('SIMULATED SIMULATED_ANSWERS');
    expect(
      of('AI', (made) => {
        made.facts.ai_trouble = 'LIMIT';
      }),
    ).toBe('OFF MONTH_LIMIT');
    expect(
      of('AI', (made) => {
        made.facts.ai_key = false;
      }),
    ).toBe('NOT_CONFIGURED NO_KEY');
  });

  it('keeps the test server simulated, but for the application', () => {
    const shown = servicesStatusOf(
      input((made) => {
        made.production = false;
        made.facts.tasks_waiting = true;
      }),
    );
    expect(shown.filter((item) => item.reason === 'TEST_SERVER').map((item) => item.id)).toEqual([
      'EMAILS',
      'MAILBOXES',
      'SMS',
      'TELEPHONY',
      'LETTERS',
      'ANTIVIRUS',
    ]);
    expect(shown.find((item) => item.id === 'APP')).toEqual({ id: 'APP', state: 'INCIDENT', reason: 'TASKS_WAITING' });
  });
});
