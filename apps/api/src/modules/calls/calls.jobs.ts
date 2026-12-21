import type { Transaction } from '../../platform/database/database';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../../platform/queue/jobs';
import { SettingValues } from '../settings/values';
import type { Vault } from '../vault/vault';
import { CallControlTelephony, NoApiTelephony, SimulatedTelephony, TelephonyError, type Telephony } from './telephony';

type AsWorker = <T>(work: (tx: Transaction) => Promise<T>) => Promise<T>;
export interface TelephonySetup {
  vault: Vault;
  production: boolean;
  /** « Production » in Paramètres techniques › Téléphonie (11/12/2026), read again every minute: simulated otherwise. */
  real: () => boolean;
  /**
   * « Licence 3CX » in Paramètres techniques › Téléphonie (19/12/2026), read again every minute: false with the licence of 4
   * extensions, without the API. Absent, the licence with the API, as before.
   */
  api?: () => boolean;
  /** Only to test the adapter: the real one is built from the vault. */
  telephony?: Telephony;
}

/**
 * The telephony the worker uses now. With the licence of 4 extensions (19/12/2026), in every environment, a telephony that
 * answers nothing (`NoApiTelephony`): neither 3CX nor any example. Otherwise simulated outside production, whatever is in the vault (3CX has no test mode), and in
 * production while Paramètres techniques › Téléphonie says « Simulé », without any recording then: no silence is kept as
 * a call of the firm. In « Production », 3CX with its two keys and the address of Paramètres techniques › Secrets et clés,
 * or nothing while one is missing.
 */
export async function telephonyOf(asWorker: AsWorker, setup: TelephonySetup): Promise<Telephony | null> {
  if (setup.telephony) return setup.telephony;
  if (setup.api && !setup.api()) return new NoApiTelephony();
  if (!setup.production) return new SimulatedTelephony();
  if (!setup.real()) return new SimulatedTelephony({ recordings: false });
  const { clientId, secret, instance } = await asWorker(async (tx) => {
    const key = async (name: 'TCX_API_CLIENT_ID' | 'TCX_API_CLIENT_SECRET') => {
      const [row] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.telephony_key(${name})`;
      return row?.id && row.value_cipher ? setup.vault.open(row.id, row.value_cipher) : null;
    };
    return {
      clientId: await key('TCX_API_CLIENT_ID'),
      secret: await key('TCX_API_CLIENT_SECRET'),
      instance: (await SettingValues.read(tx)).text('technical', 'secrets', 'instance'),
    };
  });
  if (!clientId || !secret || !/^https:\/\/[^/?#\s]+$/u.test(instance)) return null;
  return new CallControlTelephony(instance, { clientId, secret }, (url, init) => fetch(url, { ...init, redirect: 'error' }));
}

/** The tasks of the calls: in the queue `maintenance`, as nothing in them reaches a debtor. */
export function callJobs(setup: TelephonySetup): Record<string, JobDefinition> {
  return {
    // « Raccrocher » of the page Appels: 3CX ends what is under way on the extension of whoever hung up. Twice is harmless.
    'tcx-drop': {
      from: ['STAFF'],
      repeatable: true,
      async run({ payload, asAuthor, authorize }) {
        const call = String(payload.call);
        const caseId = String(payload.case);
        const extension = await asAuthor(async (tx) => {
          const found = await tx.call.findFirst({ where: { id: call, caseId, direction: 'OUTBOUND', takenBy: { not: null } }, select: { takenBy: true } });
          if (!found) throw new GiveUp('UNKNOWN_CALL');
          return (await tx.user.findUnique({ where: { id: found.takenBy! }, select: { extension: true } }))?.extension ?? null;
        });
        const asApplication = await authorize(mayActOn(caseId));
        // Without an extension, nothing of 3CX is the caller's.
        if (!extension) return;
        const telephony = await telephonyOf(asApplication, setup);
        if (!telephony) throw new GiveUp('NOT_CONNECTED');
        // Without the API, nothing is asked of 3CX: the call is ended in the 3CX app.
        if (telephony instanceof NoApiTelephony) throw new GiveUp('NO_API');
        try {
          await telephony.drop(extension);
        } catch (error) {
          if (error instanceof TelephonyError) throw new TryLater('TELEPHONY');
          throw error;
        }
      },
    },
  };
}

/**
 * The calls ringing now on the extensions of the firm, from a number known in a case: one line each, that opens the
 * window of whoever holds the extension. Run by the clock; nothing rings in simulation.
 */
export async function readRinging(asWorker: AsWorker, setup: TelephonySetup, logger: AppLogger): Promise<number> {
  const telephony = await telephonyOf(asWorker, setup);
  // Without the API, nothing is asked of 3CX: nothing rings in Legarec.
  if (!telephony || telephony instanceof NoApiTelephony) return 0;
  let ringing;
  try {
    ringing = await telephony.ringing();
  } catch (error) {
    if (!(error instanceof TelephonyError)) throw error;
    // Never what 3CX answered.
    logger.warn({ kind: 'tcx', errorType: error.name }, 'telephony unreachable');
    return 0;
  }
  let recorded = 0;
  for (const call of ringing.slice(0, 50)) {
    const [row] = await asWorker(
      (tx) => tx.$queryRaw<{ id: string | null }[]>`SELECT app.record_incoming_call(${call.caller}, ${call.extension}, ${call.id}) AS id`,
    );
    if (row?.id) recorded += 1;
  }
  return recorded;
}

/**
 * The state of the extensions of the firm, read at 3CX for the page Appels (question 243): run by the clock every 15
 * seconds. Unreachable, nothing is written, and what was read goes stale after a minute; simulated, nothing is known.
 */
export async function readPresence(asWorker: AsWorker, setup: TelephonySetup, logger: AppLogger): Promise<number | null> {
  const telephony = await telephonyOf(asWorker, setup);
  // Without the API, the state of no extension is known: nothing is written.
  if (!telephony || telephony instanceof NoApiTelephony) return null;
  let presence;
  try {
    presence = await telephony.presence();
  } catch (error) {
    if (!(error instanceof TelephonyError)) throw error;
    // Never what 3CX answered.
    logger.warn({ kind: 'tcx', errorType: error.name }, 'telephony unreachable');
    return null;
  }
  const states = JSON.stringify(presence.slice(0, 500).map(({ extension, state }) => ({ extension, state })));
  const [row] = await asWorker((tx) => tx.$queryRaw<{ kept: number }[]>`SELECT app.record_presence(${states}::jsonb) AS kept`);
  return row?.kept ?? 0;
}
