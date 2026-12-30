import type { KeyState } from '../../companies/societe-contacts';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp } from '../../platform/queue/errors';
import type { Check, JobDefinition } from '../../platform/queue/jobs';
import type { Vault } from './vault';

export interface SecretTestParts {
  directory: { keyState(key: string): Promise<KeyState> };
  vault: Vault;
  logger: AppLogger;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const holdsKeys: Check = async (tx) => {
  const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.acts_as_director('TECHNICAL') AS may`;
  return row?.may === true;
};

/** « Tester » of a key (30/12/2026): the provider is asked for its quotas, never counted; the outcome alone is kept. */
export const secretTestJobs = ({ directory, vault, logger }: SecretTestParts): Record<string, JobDefinition> => ({
  'secret-test': {
    from: ['STAFF'],
    // Asked again, the provider answers the same: nothing reaches anyone, nothing is counted.
    repeatable: true,
    run: async ({ payload, authorize }) => {
      const id = String(payload.secret);
      if (!UUID.test(id)) throw new GiveUp('NOTHING_TO_CHECK');
      const asApplication = await authorize(holdsKeys);
      const [found] = await asApplication(
        (tx) => tx.$queryRaw<{ value_cipher: Uint8Array | null; asked_at: Date | null }[]>`SELECT * FROM app.secret_to_test(${id}::uuid)`,
      );
      // Renewed, revoked or already tested.
      if (!found?.value_cipher || !found.asked_at) return;
      const { value_cipher: cipher, asked_at: asked } = found;
      let outcome: KeyState = 'UNKNOWN';
      try {
        outcome = await directory.keyState(vault.open(id, Buffer.from(cipher)));
      } catch {
        // Never the error itself: the address of the provider holds the key.
        logger.warn({ kind: 'secret-test' }, 'key not tested');
      }
      await asApplication((tx) => tx.$executeRaw`SELECT app.keep_secret_test(${id}::uuid, ${asked}::timestamptz, ${outcome})`);
    },
  },
});
