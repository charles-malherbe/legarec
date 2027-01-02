import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { createTransport } from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';

/** MX Plan of OVH: the same server for SMTP and IMAP, over TLS. */
export const OVH_MAIL_HOST = 'ssl0.ovh.net';
const TIMEOUT_MS = 20_000;
/** At most so many messages read at once; the next reading takes the rest. */
export const READ_AT_ONCE = 100;
/** A mailbox read for the first time: what arrived in the last days only, never its whole past. */
export const FIRST_READING_DAYS = 14;

export interface MailAccount {
  address: string;
  password: string;
}
export interface OutgoingMail {
  from: string;
  to: string;
  subject: string;
  html: string;
  /** The text part of the same message, for the clients that do not read HTML. */
  text?: string;
  /** `<…@legarec.fr>`, drawn before it leaves: the answer is found by it. */
  messageId: string;
  inReplyTo: string | null;
  /** A PDF written for it (the account statement of its case, question 240): never a file received. */
  attachments?: { filename: string; content: Buffer; contentType: 'application/pdf' }[];
}
export interface IncomingMail {
  uid: number;
  messageId: string | null;
  inReplyTo: string | null;
  from: string;
  fromName: string;
  subject: string;
  text: string;
  date: Date;
  attachmentName: string | null;
}
export interface Reading {
  uidValidity: bigint;
  messages: IncomingMail[];
}
/** Where the last reading stopped; null the first time, or when the server numbered its messages again. */
export interface Mark {
  uidValidity: bigint | null;
  lastUid: bigint | null;
}

/** What the mail server refused, or that it did not answer: never what it said, which may quote an address. */
export class MailRefused extends Error {
  constructor(readonly code: 'SMTP_REFUSED' | 'IMAP_UNREACHABLE' | 'IMAP_PASSWORD_REFUSED') {
    super(code);
  }
}

/** The mailboxes of legarec.fr as the worker uses them: send, copy into the sent items, read what arrived. */
export interface MailServer {
  send(account: MailAccount, mail: OutgoingMail): Promise<void>;
  appendToSent(account: MailAccount, mail: OutgoingMail): Promise<void>;
  read(account: MailAccount, mark: Mark): Promise<Reading>;
}

/** The mailboxes as the tests and development see them: nothing leaves the process. */
export class SimulatedMailServer implements MailServer {
  readonly sent: { address: string; mail: OutgoingMail }[] = [];
  readonly copies: { address: string; mail: OutgoingMail }[] = [];
  private readonly inboxes = new Map<string, IncomingMail[]>();
  /** The next sending is refused. */
  refuseNext = false;
  /** What the readings of these addresses meet. */
  readonly failing = new Map<string, 'IMAP_UNREACHABLE' | 'IMAP_PASSWORD_REFUSED'>();

  /** Something arrives in this mailbox. */
  deliver(address: string, mail: Omit<IncomingMail, 'uid'>): IncomingMail {
    const inbox = this.inboxes.get(address.toLowerCase()) ?? [];
    const item = { ...mail, uid: inbox.length + 1 };
    this.inboxes.set(address.toLowerCase(), [...inbox, item]);
    return item;
  }

  async send(account: MailAccount, mail: OutgoingMail) {
    if (this.refuseNext) {
      this.refuseNext = false;
      throw new MailRefused('SMTP_REFUSED');
    }
    this.sent.push({ address: account.address, mail });
  }

  async appendToSent(account: MailAccount, mail: OutgoingMail) {
    this.copies.push({ address: account.address, mail });
  }

  async read(account: MailAccount, mark: Mark): Promise<Reading> {
    const failure = this.failing.get(account.address.toLowerCase());
    if (failure) throw new MailRefused(failure);
    const last = mark.uidValidity === 1n ? Number(mark.lastUid ?? 0) : 0;
    const messages = (this.inboxes.get(account.address.toLowerCase()) ?? []).filter((item) => item.uid > last).slice(0, READ_AT_ONCE);
    return { uidValidity: 1n, messages };
  }
}

/** PostgreSQL refuses the character NUL, that some messages hold. */
const cut = (value: string | undefined | null, max: number) => (value ?? '').replaceAll('\0', '').slice(0, max);
/** What the login was refused for, as imapflow says it: the password, and not the network. */
const passwordRefused = (error: unknown) => (error as { authenticationFailed?: boolean } | null)?.authenticationFailed === true;

/** SMTP and IMAP of MX Plan, with the password of each mailbox. Used only with « Production » in Paramètres techniques › E-mails (was OVH_ENV). */
export class OvhMailServer implements MailServer {
  constructor(private readonly host = OVH_MAIL_HOST) {}

  async send(account: MailAccount, mail: OutgoingMail) {
    const transport = createTransport({
      host: this.host,
      port: 465,
      secure: true,
      auth: { user: account.address, pass: account.password },
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
      logger: false,
      debug: false,
    });
    try {
      await transport.sendMail(this.envelope(mail));
    } catch {
      throw new MailRefused('SMTP_REFUSED');
    } finally {
      transport.close();
    }
  }

  async appendToSent(account: MailAccount, mail: OutgoingMail) {
    const raw = await new MailComposer(this.envelope(mail)).compile().build();
    await this.session(account, async (client) => {
      const folders = await client.list();
      const sent = folders.find((folder) => folder.specialUse === '\\Sent')?.path ?? 'Sent';
      await client.append(sent, raw, ['\\Seen']);
    });
  }

  async read(account: MailAccount, mark: Mark): Promise<Reading> {
    return this.session(account, async (client) => {
      const lock = await client.getMailboxLock('INBOX', { readOnly: true });
      try {
        const box = client.mailbox;
        if (!box) throw new MailRefused('IMAP_UNREACHABLE');
        const uidValidity = BigInt(box.uidValidity);
        const same = mark.uidValidity === uidValidity && mark.lastUid !== null;
        const found = same
          ? await client.search({ uid: `${Number(mark.lastUid) + 1}:*` }, { uid: true })
          : await client.search({ since: new Date(Date.now() - FIRST_READING_DAYS * 86_400_000) }, { uid: true });
        // `n:*` always answers the last message, even when it is older than n.
        const uids = (found || [])
          .filter((uid) => !same || uid > Number(mark.lastUid))
          .sort((a, b) => a - b)
          .slice(0, READ_AT_ONCE);
        const messages: IncomingMail[] = [];
        if (uids.length)
          for await (const item of client.fetch(uids, { uid: true, source: true }, { uid: true })) {
            if (!item.source) continue;
            const parsed = await simpleParser(item.source, { skipHtmlToText: false, skipImageLinks: true });
            const from = parsed.from?.value[0];
            messages.push({
              uid: item.uid,
              messageId: parsed.messageId ? cut(parsed.messageId, 998) : null,
              inReplyTo: typeof parsed.inReplyTo === 'string' ? cut(parsed.inReplyTo, 998) : null,
              from: cut(from?.address, 254),
              fromName: cut(from?.name, 200),
              subject: cut(parsed.subject, 300),
              text: cut(parsed.text, 100_000),
              date: parsed.date ?? new Date(),
              attachmentName: parsed.attachments[0]?.filename ? cut(parsed.attachments[0].filename, 255) : null,
            });
          }
        return { uidValidity, messages: messages.sort((a, b) => a.uid - b.uid) };
      } finally {
        lock.release();
      }
    });
  }

  private envelope(mail: OutgoingMail) {
    return {
      from: mail.from,
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      ...(mail.text ? { text: mail.text } : {}),
      messageId: mail.messageId,
      ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo, references: [mail.inReplyTo] } : {}),
      ...(mail.attachments?.length ? { attachments: mail.attachments } : {}),
    };
  }

  /** Connected, tried a second time when the server did not answer; a password refused is never tried again, OVH would block it. */
  private async connected(account: MailAccount): Promise<ImapFlow> {
    for (let attempt = 1; ; attempt += 1) {
      const client = this.client(account);
      try {
        await client.connect();
        return client;
      } catch (error) {
        client.close();
        if (passwordRefused(error)) throw new MailRefused('IMAP_PASSWORD_REFUSED');
        if (attempt === 2) throw new MailRefused('IMAP_UNREACHABLE');
      }
    }
  }

  private client(account: MailAccount) {
    return new ImapFlow({
      host: this.host,
      port: 993,
      secure: true,
      auth: { user: account.address, pass: account.password },
      logger: false,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
    });
  }

  private async session<T>(account: MailAccount, work: (client: ImapFlow) => Promise<T>): Promise<T> {
    const client = await this.connected(account);
    try {
      return await work(client);
    } catch (error) {
      throw error instanceof MailRefused ? error : new MailRefused('IMAP_UNREACHABLE');
    } finally {
      await client.logout().catch(() => undefined);
    }
  }
}
