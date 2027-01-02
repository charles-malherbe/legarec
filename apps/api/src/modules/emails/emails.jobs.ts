import { randomUUID } from 'node:crypto';
import type { EmailConfig } from '@legarec/contracts';
import type { EmailRenderer, EmailVersions } from '../../emails/renderer';
import { StaffMessagesService, type MailboxTransport } from '../../emails/staff-messages.service';
import { Keyring } from '../../platform/crypto/keyring';
import type { Transaction } from '../../platform/database/database';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition, type Run } from '../../platform/queue/jobs';
import { codesOfSender, withoutCodes } from '../debtor-access/code-out';
import { keysIn } from '../vault/internal-keys';
import type { Vault } from '../vault/vault';
import { passwordBinding } from '../mailboxes/mailbox-password';
import { FirmIncomplete } from '../../platform/pdf/pdf';
import { billingPdfWriter } from '../remittances/billing-pdf.jobs';
import { caseStatements, STATEMENT_FILE, type StatementParts } from './case-statement';
import { MailRefused, type IncomingMail, type MailAccount, type OutgoingMail, type MailServer } from './mail-server';

export interface EmailParts {
  vault: Vault;
  /** « Production » for the mailboxes in Paramètres techniques › E-mails (was OVH_ENV), read again each minute: the real mailboxes. Simulated otherwise, whatever the vault holds. */
  real: () => boolean;
  simulated: MailServer;
  server: MailServer;
  renderer: EmailRenderer;
  settings: () => Promise<EmailConfig>;
  /** The versions of the e-mails the firm published (lot H3): that of the message of a colleague, read before each one. */
  versions?: () => Promise<EmailVersions>;
  /** The PDF a message may carry: the account statement of its case (question 240), an invoice or a credit note (V3). */
  statements?: StatementParts;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const DOMAIN = 'legarec.fr';
/** Rendered only: the worker sends what it renders itself. */
const NOWHERE: MailboxTransport = {
  send: () => Promise.reject(new Error('not here')),
  appendToSent: () => Promise.reject(new Error('not here')),
};
/** An address that only bounces: never a debtor nor a case. */
const BOUNCE = /^(mailer-daemon|postmaster)@/iu;

async function passwordOf(tx: Transaction, vault: Vault, mailboxId: string, cipher: Uint8Array): Promise<string> {
  const [current, ...previous] = await keysIn(tx, vault, 'MAILBOX_SECRETS_KEY');
  return new Keyring(current!, previous).decrypt(cipher, passwordBinding(mailboxId)).toString();
}

/**
 * A message of a collaborator, from their own OVH mailbox (SMTP), then copied into its sent items (IMAP). Never through
 * Resend, not even when OVH refuses it. One try: it reaches a person.
 */
export function staffEmailJobs(parts: EmailParts): Record<string, JobDefinition> {
  const server = parts.real() ? parts.server : parts.simulated;
  const statementOf = parts.statements ? caseStatements(parts.statements) : null;
  const billingOf = parts.statements ? billingPdfWriter(parts.statements.pdf, parts.statements.templates, parts.statements.storage) : null;
  return {
    'staff-email': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ payload, asAuthor, authorize }) => {
        const exchangeId = typeof payload.exchangeId === 'string' && UUID.test(payload.exchangeId) ? payload.exchangeId : null;
        if (!exchangeId) throw new GiveUp('NO_IDENTIFIER');
        // What the author reads of it now: a case they no longer act on keeps it from leaving.
        const seen = await asAuthor((tx) => tx.exchange.findUnique({ where: { id: exchangeId }, select: { caseId: true } }));
        if (!seen) throw new GiveUp('NOT_FOUND');
        const asApplication = await authorize(seen.caseId ? mayActOn(seen.caseId) : async () => true);
        const found = await asApplication(async (tx) => {
          const exchange = await tx.exchange.findUnique({
            where: { id: exchangeId },
            select: {
              state: true,
              authorId: true,
              mailboxId: true,
              counterpart: true,
              subject: true,
              text: true,
              inReplyTo: true,
              caseId: true,
              withStatement: true,
              billingDocumentId: true,
            },
          });
          if (!exchange?.mailboxId || !exchange.authorId) return null;
          const box = await tx.mailbox.findUnique({ where: { id: exchange.mailboxId }, select: { address: true, passwordCipher: true, protected: true } });
          const author = await tx.user.findUnique({
            where: { id: exchange.authorId },
            select: { firstName: true, lastName: true, role: true, extension: true },
          });
          const [found] = exchange.caseId
            ? await tx.$queryRaw<{ reference: string; creditor: string }[]>`
                SELECT c.reference, k.name AS creditor FROM cases c JOIN creditors k ON k.id = c.creditor_id WHERE c.id = ${exchange.caseId}::uuid`
            : [];
          if (!box?.passwordCipher || box.protected || !author) return null;
          const password = await passwordOf(tx, parts.vault, exchange.mailboxId, box.passwordCipher);
          return { exchange, box, author, password, found };
        });
        if (found?.exchange.state !== 'QUEUED') {
          if (found === null)
            await asApplication((tx) =>
              tx.exchange.updateMany({ where: { id: exchangeId, state: 'QUEUED' }, data: { state: 'FAILED', errorCode: 'NO_MAILBOX' } }),
            );
          return;
        }
        const { exchange, box, author, password } = found;
        const renderer = parts.versions ? parts.renderer.using(await parts.versions()) : parts.renderer;
        const service = new StaffMessagesService(renderer, await parts.settings(), NOWHERE);
        const built = await service.build(
          {
            firstName: author.firstName,
            lastName: author.lastName,
            role: author.role === 'CREDITOR' ? null : author.role,
            email: box.address,
            extension: author.extension,
          },
          {
            to: exchange.counterpart,
            subject: exchange.subject,
            text: exchange.text,
            recipientIsDebtor: exchange.caseId !== null,
            caseReference: found.found?.reference,
            creditorName: found.found?.creditor,
          },
        );
        const mail: OutgoingMail = { ...built, messageId: `<${randomUUID()}@${DOMAIN}>`, inReplyTo: exchange.inReplyTo };
        if (exchange.withStatement) {
          // Written now, from what the case owes today: never kept, never sent without it.
          let statement: Buffer | string;
          try {
            statement = exchange.caseId && statementOf ? await statementOf(asAuthor, asApplication, exchange.caseId) : 'NOT_AVAILABLE';
          } catch (error) {
            if (!(error instanceof FirmIncomplete)) throw error;
            statement = 'FIRM_INCOMPLETE';
          }
          if (typeof statement === 'string') {
            await asApplication((tx) =>
              tx.exchange.updateMany({ where: { id: exchangeId, state: 'QUEUED' }, data: { state: 'FAILED', errorCode: statement } }),
            );
            throw new GiveUp(statement);
          }
          mail.attachments = [{ filename: STATEMENT_FILE, content: statement, contentType: 'application/pdf' }];
        }
        if (exchange.billingDocumentId) {
          // With the rights of its author, read again: a delegation withdrawn since keeps it from leaving.
          const written = billingOf
            ? await billingOf(asAuthor, asApplication, exchange.billingDocumentId).catch(() => 'NOT_AVAILABLE' as const)
            : 'NOT_AVAILABLE';
          if (typeof written === 'string') {
            await asApplication((tx) => tx.exchange.updateMany({ where: { id: exchangeId, state: 'QUEUED' }, data: { state: 'FAILED', errorCode: written } }));
            throw new GiveUp(written);
          }
          mail.attachments = [...(mail.attachments ?? []), { filename: written.name, content: written.bytes, contentType: 'application/pdf' }];
        }
        const account: MailAccount = { address: box.address, password };
        try {
          await server.send(account, mail);
        } catch (error) {
          const code = error instanceof MailRefused ? error.code : 'SMTP_REFUSED';
          await asApplication((tx) => tx.exchange.updateMany({ where: { id: exchangeId }, data: { state: 'FAILED', errorCode: code } }));
          throw new GiveUp(code);
        }
        await asApplication((tx) => tx.exchange.updateMany({ where: { id: exchangeId }, data: { state: 'SENT', messageId: mail.messageId } }));
        // It has left: a copy that fails must not make it look unsent.
        await server.appendToSent(account, mail).catch(() => undefined);
      },
    },
  };
}

/** Why a mailbox was not read, in the words of the column `read_error`. */
const READ_ERRORS: Partial<Record<MailRefused['code'], string>> = { IMAP_UNREACHABLE: 'UNREACHABLE', IMAP_PASSWORD_REFUSED: 'PASSWORD_REFUSED' };

interface BoxToRead {
  id: string;
  address: string;
  protected: boolean;
  password_cipher: Uint8Array | null;
  imap_uidvalidity: bigint | null;
  imap_last_uid: bigint | null;
}

/**
 * Every few minutes, what arrived in each mailbox ready at OVH (recouvrement@ with the password typed in Secrets): written
 * once each (by its Message-ID), in the conversation it answers, or that of its address; of the case whose contact it is,
 * when exactly one open case knows that address.
 */
export async function readMailboxes(asWorker: Run, parts: Omit<EmailParts, 'renderer' | 'settings'> & { logger: AppLogger }): Promise<number> {
  const server = parts.real() ? parts.server : parts.simulated;
  const boxes = await asWorker(
    (tx) =>
      tx.$queryRaw<BoxToRead[]>`
      SELECT id, address::text, protected, password_cipher, imap_uidvalidity, imap_last_uid FROM mailboxes
      WHERE ovh_state = 'DONE' AND (password_cipher IS NOT NULL OR protected) ORDER BY address`,
  );
  let read = 0;
  for (const box of boxes) {
    const failed = (readError: string) => asWorker((tx) => tx.mailbox.updateMany({ where: { id: box.id }, data: { readError } }));
    try {
      const password = await asWorker(async (tx) => {
        if (box.password_cipher) return passwordOf(tx, parts.vault, box.id, box.password_cipher);
        const [secret] = await tx.$queryRaw<{ id: string; value_cipher: Uint8Array }[]>`SELECT * FROM app.collection_mailbox_password()`;
        return secret ? parts.vault.open(secret.id, secret.value_cipher) : null;
      });
      if (!password) {
        await failed('NO_PASSWORD');
        continue;
      }
      const reading = await server.read({ address: box.address, password }, { uidValidity: box.imap_uidvalidity, lastUid: box.imap_last_uid });
      for (const mail of reading.messages) {
        const write = () => asWorker((tx) => record(tx, parts.vault, box, mail));
        // Tried twice, then left at OVH and said on the screen: one message never holds back those that follow it. A
        // database that does not answer fails on the next line too: the message is then read again the next time.
        const kept = await write()
          .catch(write)
          .then(
            () => true,
            () => false,
          );
        await asWorker((tx) =>
          tx.mailbox.updateMany({
            where: { id: box.id },
            data: { imapUidvalidity: reading.uidValidity, imapLastUid: BigInt(mail.uid), ...(kept ? {} : { skippedMessageAt: new Date() }) },
          }),
        );
        if (kept) read += 1;
        else parts.logger.warn({ errorType: 'MESSAGE_NOT_WRITTEN' }, 'message left in its mailbox');
      }
      await asWorker((tx) =>
        tx.mailbox.updateMany({
          where: { id: box.id },
          // Numbered again by the server: read from the last days again, each message still written once.
          data: {
            imapUidvalidity: reading.uidValidity,
            lastSyncedAt: new Date(),
            readError: null,
            ...(box.imap_uidvalidity !== reading.uidValidity && !reading.messages.length ? { imapLastUid: null } : {}),
          },
        }),
      );
    } catch (error) {
      // One mailbox that does not answer never holds the others back; neither its address nor what the server said.
      parts.logger.warn({ errorType: error instanceof MailRefused ? error.code : error instanceof TryLater ? 'TRY_LATER' : 'IMAP_FAILED' }, 'mailbox not read');
      await failed((error instanceof MailRefused && READ_ERRORS[error.code]) || 'FAILED').catch(() => undefined);
    }
  }
  return read;
}

/**
 * « Actualiser » (23/12/2026): the mailboxes read at once, by the same code as the clock. A task has its own name: one that
 * bore the name of the schedule would never be marked as done. Repeatable: each message is written once.
 */
export const mailboxReadingJobs = (read: () => Promise<unknown>): Record<string, JobDefinition> => ({
  'imap-read-now': {
    from: ['STAFF'],
    repeatable: true,
    run: async ({ authorize }) => {
      // Whoever asked still has an account in service.
      await authorize(() => Promise.resolve(true));
      await read();
    },
  },
});

async function record(tx: Transaction, vault: Vault, box: BoxToRead, mail: IncomingMail) {
  if (!mail.from || mail.from.length < 3) return;
  const messageId = mail.messageId ?? `<uid-${String(box.imap_uidvalidity ?? 0)}-${mail.uid}@${DOMAIN}>`;
  const known = await tx.exchange.findFirst({ where: { mailboxId: box.id, messageId }, select: { id: true } });
  if (known) return;
  const answered = mail.inReplyTo
    ? await tx.exchange.findFirst({ where: { messageId: mail.inReplyTo, direction: 'OUT' }, select: { conversationId: true, caseId: true, creditorId: true } })
    : null;
  let conversation = answered ? { id: answered.conversationId, caseId: answered.caseId, creditorId: answered.creditorId } : null;
  // The access code of whoever may have written never reaches the tables, the screens nor the AI (security review).
  const codesOf = (caseId: string | null) => codesOfSender(tx, vault, { caseId, kind: 'EMAIL', value: mail.from!.toLowerCase() });
  let codes: string[] | null = null;
  if (!conversation) {
    const same = await tx.conversation.findFirst({
      where: { kind: 'EMAIL', mailboxId: box.id, counterpart: mail.from, archivedAt: null },
      orderBy: { lastMessageAt: 'desc' },
      select: { id: true, caseId: true, creditorId: true },
    });
    conversation = same;
  }
  if (!conversation) {
    // The case whose contact this address is, when only one open case knows it; otherwise, the holder decides.
    const cases = BOUNCE.test(mail.from)
      ? []
      : await tx.$queryRaw<{ case_id: string; creditor_id: string }[]>`
          SELECT DISTINCT k.case_id, k.creditor_id FROM case_contacts k JOIN cases c ON c.id = k.case_id
          WHERE k.kind = 'EMAIL' AND k.invalidated_at IS NULL AND k.value_normalized = ${mail.from.toLowerCase()} AND c.closed_on IS NULL AND c.anonymized_at IS NULL
          LIMIT 2`;
    const only = cases.length === 1 ? cases[0]! : null;
    codes = await codesOf(only?.case_id ?? null);
    const made = await tx.conversation.create({
      data: {
        kind: 'EMAIL',
        mailboxId: box.id,
        caseId: only?.case_id ?? null,
        creditorId: only?.creditor_id ?? null,
        counterpart: mail.from,
        counterpartName: mail.fromName,
        subject: withoutCodes(mail.subject, codes),
        category: BOUNCE.test(mail.from) ? 'BOUNCE' : 'OTHER',
        unread: true,
        lastMessageAt: mail.date,
      },
      select: { id: true },
    });
    conversation = { id: made.id, caseId: only?.case_id ?? null, creditorId: only?.creditor_id ?? null };
  }
  codes ??= await codesOf(conversation.caseId);
  await tx.exchange.create({
    data: {
      conversationId: conversation.id,
      caseId: conversation.caseId,
      creditorId: conversation.creditorId,
      channel: 'EMAIL',
      direction: 'IN',
      state: 'RECEIVED',
      mailboxId: box.id,
      counterpart: mail.from,
      subject: withoutCodes(mail.subject, codes),
      text: withoutCodes(mail.text, codes),
      messageId,
      inReplyTo: mail.inReplyTo,
      imapUid: BigInt(mail.uid),
      attachmentName: mail.attachmentName === null ? null : withoutCodes(mail.attachmentName, codes),
      occurredAt: mail.date,
    },
    select: { id: true },
  });
  await tx.conversation.updateMany({ where: { id: conversation.id }, data: { unread: true, archivedAt: null, lastMessageAt: mail.date } });
}
