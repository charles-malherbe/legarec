import type { Transaction } from '../../platform/database/database';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import { keysIn } from '../vault/internal-keys';
import type { Vault } from '../vault/vault';
import { Keyring } from '../../platform/crypto/keyring';
import { passwordBinding } from './mailbox-password';
import { OvhMailClient, OvhRefused, type JsonClient, type MailApi } from './ovh';

interface Parts {
  vault: Vault;
  /** `OVH_ENV=production`, said in so many words: the real mailboxes, with the keys of the vault. */
  real: boolean;
  /** OVH as the tests and development see it. */
  simulated: MailApi;
  client: JsonClient;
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

/**
 * What the screen of the mailboxes asked, done at OVH. A task carries an identifier only: the address, the password and the
 * text are read again here, with the rights of the application once the author's are checked.
 */
export function mailboxJobs({ vault, real, simulated, client }: Parts): Record<string, JobDefinition> {
  const ovh = async (asApplication: Run): Promise<MailApi> => {
    if (!real) return simulated;
    const rows = await asApplication((tx) => tx.$queryRaw<{ name: string; id: string; value_cipher: Uint8Array }[]>`SELECT * FROM app.ovh_mail_keys()`);
    const value = (name: string) => {
      const row = rows.find((item) => item.name === name);
      return row ? vault.open(row.id, row.value_cipher) : null;
    };
    const [appKey, appSecret, consumerKey] = ['OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY'].map(value);
    // Nothing has left: it waits for the keys.
    if (!appKey || !appSecret || !consumerKey) throw new TryLater('NO_KEY');
    return new OvhMailClient(client, { appKey, appSecret, consumerKey });
  };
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
          await failed(asApplication, (tx) => tx.mailbox.updateMany({ where: { id: mailboxId }, data: { ovhState: 'FAILED' } }), error);
        }
        await asApplication((tx) => tx.mailbox.updateMany({ where: { id: mailboxId }, data: { ovhState: 'DONE' } }));
        // A collaborator is invited once their mailbox exists (lot K), by whoever created it, if they are still invited.
        const holder = box.holderId;
        if (holder)
          await asAuthor(async (tx) => {
            const user = await tx.user.findUnique({ where: { id: holder }, select: { status: true } });
            if (user?.status === 'INVITED')
              await tx.$queryRaw`SELECT app.enqueue('email', 'invitation', ${JSON.stringify({ userId: holder })}::jsonb, ${`mailbox-invitation:${holder}`}, NULL::timestamptz)`;
          });
      },
    },
    // The password of the line, read when it runs: asked again, the same is set again.
    'mailbox-password': {
      from: ['STAFF'],
      repeatable: true,
      run: async ({ payload, authorize }) => {
        const mailboxId = id(payload.mailboxId);
        const asApplication = await authorize(inCharge);
        const box = await asApplication((tx) =>
          tx.mailbox.findUnique({ where: { id: mailboxId }, select: { address: true, passwordCipher: true, ovhState: true, protected: true } }),
        );
        if (!box?.passwordCipher || box.protected || box.ovhState !== 'PENDING') return;
        const api = await ovh(asApplication);
        const secret = await password(asApplication, mailboxId, box.passwordCipher);
        try {
          await api.changePassword(localOf(box.address), secret);
        } catch (error) {
          await failed(
            asApplication,
            (tx) => tx.mailbox.updateMany({ where: { id: mailboxId, passwordCipher: box.passwordCipher }, data: { ovhState: 'FAILED' } }),
            error,
          );
        }
        // A password drawn again meanwhile waits for its own task.
        await asApplication((tx) => tx.mailbox.updateMany({ where: { id: mailboxId, passwordCipher: box.passwordCipher }, data: { ovhState: 'DONE' } }));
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
