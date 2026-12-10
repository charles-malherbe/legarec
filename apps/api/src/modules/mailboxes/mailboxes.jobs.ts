import type { Transaction } from '../../platform/database/database';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import { keysIn } from '../vault/internal-keys';
import type { Vault } from '../vault/vault';
import { Keyring } from '../../platform/crypto/keyring';
import type { MailboxProblem } from '@legarec/contracts';
import { passwordBinding } from './mailbox-password';
import { OvhMailClient, OvhRefused, type JsonClient, type MailApi } from './ovh';

export interface MailboxParts {
  vault: Vault;
  /** « Production » for the mailboxes in Paramètres techniques › E-mails (was OVH_ENV), read again each minute: the real mailboxes, with the keys of the vault. */
  real: () => boolean;
  /** OVH as the tests and development see it. */
  simulated: MailApi;
  client: JsonClient;
}

/** OVH, with the keys of the vault read by the worker; simulated unless the mailboxes are in « Production » (was OVH_ENV). */
async function mailApiOf(asApplication: Run, { vault, real, simulated, client }: MailboxParts): Promise<MailApi> {
  if (!real()) return simulated;
  const rows = await asApplication((tx) => tx.$queryRaw<{ name: string; id: string; value_cipher: Uint8Array }[]>`SELECT * FROM app.ovh_mail_keys()`);
  const value = (name: string) => {
    const row = rows.find((item) => item.name === name);
    return row ? vault.open(row.id, row.value_cipher) : null;
  };
  const [appKey, appSecret, consumerKey] = ['OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY'].map(value);
  // Nothing has left: it waits for the keys.
  if (!appKey || !appSecret || !consumerKey) throw new TryLater('NO_KEY');
  return new OvhMailClient(client, { appKey, appSecret, consumerKey });
}

/**
 * The mailboxes as OVH has them, every night (question 239): size and space used of each, and those made outside the
 * application written in, with no password known. Nothing leaves but reads of OVH; never a deletion here.
 */
export async function censusMailboxes(asWorker: Run, parts: MailboxParts & { logger: AppLogger }): Promise<{ seen: number; found: number }> {
  try {
    const api = await mailApiOf(asWorker, parts);
    const accounts = await api.listAccounts();
    let found = 0;
    for (const account of accounts) {
      const [row] = await asWorker(
        (tx) =>
          tx.$queryRaw<{ added: boolean }[]>`SELECT app.record_ovh_mailbox(${account.local}, ${account.sizeMb}::integer, ${account.usedMb}::integer) AS added`,
      );
      if (row?.added) found += 1;
    }
    if (found) parts.logger.info({ count: found }, 'mailboxes found at ovh');
    return { seen: accounts.length, found };
  } catch (error) {
    parts.logger.warn(
      { errorType: error instanceof OvhRefused ? error.code : error instanceof TryLater ? 'NO_KEY' : 'CENSUS_FAILED' },
      'mailboxes not read at ovh',
    );
    return { seen: 0, found: 0 };
  }
}

const RESEAL_BATCH = 200;

/**
 * What an older MAILBOX_SECRETS_KEY wrote is encrypted again under the current one. A password that no key opens is left as
 * it is, and counted: the screen still shows its mailbox, and a new password mends it.
 */
export async function resealMailboxPasswords(asApplication: Run, vault: Vault): Promise<{ resealed: number; unreadable: number }> {
  const counts = { resealed: 0, unreadable: 0 };
  let last = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const read = await asApplication(async (tx) => {
      const [current, ...previous] = await keysIn(tx, vault, 'MAILBOX_SECRETS_KEY');
      const ring = new Keyring(current!, previous);
      const rows = await tx.mailbox.findMany({
        where: { id: { gt: last }, passwordCipher: { not: null } },
        select: { id: true, passwordCipher: true },
        orderBy: { id: 'asc' },
        take: RESEAL_BATCH,
      });
      for (const { id: mailboxId, passwordCipher } of rows) {
        if (!passwordCipher || !ring.isOutdated(passwordCipher)) continue;
        const binding = passwordBinding(mailboxId);
        let secret: Buffer;
        try {
          secret = ring.decrypt(passwordCipher, binding);
        } catch {
          counts.unreadable += 1;
          continue;
        }
        // A password drawn again meanwhile stays.
        const { count } = await tx.mailbox.updateMany({
          where: { id: mailboxId, passwordCipher },
          data: { passwordCipher: new Uint8Array(ring.encrypt(secret, binding)) },
        });
        counts.resealed += count;
      }
      return rows;
    });
    if (read.length < RESEAL_BATCH) return counts;
    last = read.at(-1)!.id;
  }
}

/** Once per collaborator, whichever task comes first: the key of the task makes the second a no-op. */
async function inviteHolder(asAuthor: Run, holder: string | null): Promise<void> {
  if (!holder) return;
  await asAuthor(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: holder }, select: { status: true } });
    if (user?.status === 'INVITED')
      await tx.$queryRaw`SELECT app.enqueue('email', 'invitation', ${JSON.stringify({ userId: holder })}::jsonb, ${`mailbox-invitation:${holder}`}, NULL::timestamptz)`;
  });
}

/** Whoever asked still holds Paramètres techniques. */
const inCharge = async (tx: Transaction) => {
  const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.acts_as_director('TECHNICAL') AS may`;
  return row?.may === true;
};
const id = (value: unknown): string => {
  if (typeof value !== 'string') throw new GiveUp('NO_IDENTIFIER');
  return value;
};
const localOf = (address: string) => address.split('@')[0]!;
/** What OVH refused stays refused: the screen shows it, and a person asks again. */
const codeOf = (error: unknown) => (error instanceof OvhRefused ? error.code : 'OVH_UNREACHABLE');
/** Why, as the screen says it (closed list of `mailboxes.ovh_error`): never what OVH wrote. */
export function problemOf(error: unknown): MailboxProblem {
  if (!(error instanceof OvhRefused) || error.code === 'OVH_UNREACHABLE') return 'UNREACHABLE';
  if (error.code === 'OVH_NOT_FOUND') return 'NOT_FOUND';
  if (error.status === 409) return 'ADDRESS_EXISTS';
  if (error.status === 401 || error.status === 403) return 'RIGHTS';
  if (error.status === 429) return 'TOO_MANY';
  return 'REFUSED';
}

/**
 * What the screen of the mailboxes asked, done at OVH. A task carries an identifier only: the address, the password and the
 * text are read again here, with the rights of the application once the author's are checked.
 */
export function mailboxJobs({ vault, real, simulated, client }: MailboxParts): Record<string, JobDefinition> {
  const ovh = (asApplication: Run) => mailApiOf(asApplication, { vault, real, simulated, client });
  const password = async (asApplication: Run, mailboxId: string, cipher: Uint8Array) =>
    asApplication(async (tx) => {
      const [current, ...previous] = await keysIn(tx, vault, 'MAILBOX_SECRETS_KEY');
      return new Keyring(current!, previous).decrypt(cipher, passwordBinding(mailboxId)).toString();
    });
  const failed = async (asApplication: Run, work: (tx: Transaction) => Promise<unknown>, error: unknown): Promise<never> => {
    if (error instanceof TryLater || error instanceof GiveUp) throw error;
    await asApplication(work);
    throw new GiveUp(codeOf(error));
  };

  return {
    // Started by a renewal of MAILBOX_SECRETS_KEY; the night does it again for what it would have left.
    'reseal-mailbox-passwords': {
      from: ['STAFF'],
      repeatable: true,
      run: async ({ authorize }) => {
        const { unreadable } = await resealMailboxPasswords(await authorize(inCharge), vault);
        if (unreadable) throw new GiveUp('UNREADABLE_PASSWORDS');
      },
    },
    // Not twice: OVH would refuse an address it has, and the invitation reaches a person.
    'mailbox-create': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ payload, authorize, asAuthor }) => {
        const mailboxId = id(payload.mailboxId);
        const asApplication = await authorize(inCharge);
        const box = await asApplication((tx) =>
          tx.mailbox.findUnique({ where: { id: mailboxId }, select: { address: true, sizeMb: true, passwordCipher: true, ovhState: true, holderId: true } }),
        );
        if (!box?.passwordCipher || box.ovhState !== 'PENDING') return;
        const api = await ovh(asApplication);
        const secret = await password(asApplication, mailboxId, box.passwordCipher);
        try {
          await api.createAccount(localOf(box.address), secret, box.sizeMb);
        } catch (error) {
          await failed(
            asApplication,
            (tx) => tx.mailbox.updateMany({ where: { id: mailboxId, removing: false }, data: { ovhState: 'FAILED', ovhError: problemOf(error) } }),
            error,
          );
        }
        await asApplication((tx) => tx.mailbox.updateMany({ where: { id: mailboxId, removing: false }, data: { ovhState: 'DONE' } }));
        // A collaborator is invited once their mailbox exists (lot K), by whoever created it, if they are still invited.
        await inviteHolder(asAuthor, box.holderId);
      },
    },
    // The password of the line, read when it runs: asked again, the same is set again.
    'mailbox-password': {
      from: ['STAFF'],
      repeatable: true,
      run: async ({ payload, authorize, asAuthor }) => {
        const mailboxId = id(payload.mailboxId);
        const asApplication = await authorize(inCharge);
        const box = await asApplication((tx) =>
          tx.mailbox.findUnique({ where: { id: mailboxId }, select: { address: true, passwordCipher: true, ovhState: true, protected: true, holderId: true } }),
        );
        if (!box?.passwordCipher || box.protected || box.ovhState !== 'PENDING') return;
        const api = await ovh(asApplication);
        const secret = await password(asApplication, mailboxId, box.passwordCipher);
        try {
          await api.changePassword(localOf(box.address), secret);
        } catch (error) {
          await failed(
            asApplication,
            (tx) =>
              tx.mailbox.updateMany({ where: { id: mailboxId, passwordCipher: box.passwordCipher }, data: { ovhState: 'FAILED', ovhError: problemOf(error) } }),
            error,
          );
        }
        // A password drawn again meanwhile waits for its own task.
        await asApplication((tx) => tx.mailbox.updateMany({ where: { id: mailboxId, passwordCipher: box.passwordCipher }, data: { ovhState: 'DONE' } }));
        // A mailbox found at OVH (question 239) invites nobody: its holder, still invited, is once it has a password.
        await inviteHolder(asAuthor, box.holderId);
      },
    },
    // Removed at OVH with all its messages (10/12/2026), its redirections and its reply first. Asked again, a mailbox OVH
    // no longer has is removed already: harmless twice.
    'mailbox-remove': {
      from: ['STAFF'],
      repeatable: true,
      run: async ({ payload, authorize }) => {
        const mailboxId = id(payload.mailboxId);
        const asApplication = await authorize(inCharge);
        const box = await asApplication((tx) =>
          tx.mailbox.findUnique({
            where: { id: mailboxId },
            select: {
              address: true,
              protected: true,
              removing: true,
              removedAt: true,
              ovhState: true,
              redirections: { select: { ovhId: true } },
              autoReply: { select: { mailboxId: true } },
            },
          }),
        );
        if (!box?.removing || box.removedAt || box.protected || box.ovhState !== 'PENDING') return;
        const api = await ovh(asApplication);
        const local = localOf(box.address);
        try {
          for (const { ovhId } of box.redirections) if (ovhId) await api.removeRedirection(ovhId);
          if (box.autoReply) await api.removeResponder(local);
          await api.deleteAccount(local);
        } catch (error) {
          await failed(
            asApplication,
            (tx) =>
              tx.mailbox.updateMany({ where: { id: mailboxId, removing: true, removedAt: null }, data: { ovhState: 'FAILED', ovhError: problemOf(error) } }),
            error,
          );
        }
        await asApplication((tx) => tx.$queryRaw`SELECT app.mailbox_removed(${mailboxId}::uuid)`);
      },
    },
    // Added, changed or removed, as the line says now. Not twice: an addition would be made twice at OVH.
    'mailbox-redirection': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ payload, authorize }) => {
        const redirectionId = id(payload.redirectionId);
        const asApplication = await authorize(inCharge);
        const line = await asApplication((tx) =>
          tx.mailboxRedirection.findUnique({
            where: { id: redirectionId },
            select: { target: true, ovhId: true, ovhState: true, removing: true, mailbox: { select: { address: true } } },
          }),
        );
        if (line?.ovhState !== 'PENDING') return;
        const api = await ovh(asApplication);
        try {
          if (line.removing) {
            if (line.ovhId) await api.removeRedirection(line.ovhId);
            await asApplication((tx) => tx.mailboxRedirection.deleteMany({ where: { id: redirectionId } }));
            return;
          }
          const ovhId = line.ovhId ?? (await api.addRedirection(line.mailbox.address, line.target));
          if (line.ovhId) await api.changeRedirection(line.ovhId, line.target);
          await asApplication(async (tx) => {
            await tx.mailboxRedirection.updateMany({ where: { id: redirectionId }, data: { ovhId } });
            // Changed or removed meanwhile: its own task follows.
            await tx.mailboxRedirection.updateMany({ where: { id: redirectionId, target: line.target, removing: false }, data: { ovhState: 'DONE' } });
          });
        } catch (error) {
          await failed(
            asApplication,
            (tx) =>
              tx.mailboxRedirection.updateMany({ where: { id: redirectionId, target: line.target, removing: line.removing }, data: { ovhState: 'FAILED' } }),
            error,
          );
        }
      },
    },
    // The text of the line, set again as it is: harmless twice.
    'mailbox-auto-reply': {
      from: ['STAFF'],
      repeatable: true,
      run: async ({ payload, authorize }) => {
        const mailboxId = id(payload.mailboxId);
        const asApplication = await authorize(inCharge);
        const reply = await asApplication((tx) =>
          tx.mailboxAutoReply.findUnique({
            where: { mailboxId },
            select: { text: true, until: true, ovhState: true, removing: true, mailbox: { select: { address: true, protected: true } } },
          }),
        );
        if (reply?.ovhState !== 'PENDING' || reply.mailbox.protected) return;
        const api = await ovh(asApplication);
        const local = localOf(reply.mailbox.address);
        try {
          if (reply.removing) {
            await api.removeResponder(local);
            await asApplication((tx) => tx.mailboxAutoReply.deleteMany({ where: { mailboxId } }));
            return;
          }
          const until = reply.until ? reply.until.toISOString().slice(0, 10) : null;
          await api.setResponder(local, reply.text, until, true).catch((error: unknown) => {
            if (error instanceof OvhRefused && error.code === 'OVH_NOT_FOUND') return api.setResponder(local, reply.text, until, false);
            throw error;
          });
          await asApplication((tx) =>
            tx.mailboxAutoReply.updateMany({ where: { mailboxId, text: reply.text, until: reply.until, removing: false }, data: { ovhState: 'DONE' } }),
          );
        } catch (error) {
          await failed(
            asApplication,
            (tx) =>
              tx.mailboxAutoReply.updateMany({
                where: { mailboxId, text: reply.text, until: reply.until, removing: reply.removing },
                data: { ovhState: 'FAILED' },
              }),
            error,
          );
        }
      },
    },
  };
}
