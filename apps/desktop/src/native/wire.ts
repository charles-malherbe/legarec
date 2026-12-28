import { z } from 'zod';

/**
 * What the native side says to the screens, and what they send it (28/12/2026): the shapes of src-tauri/core/src/wire.rs,
 * mailbox.rs, notices.rs and signals.rs. Both sides are held to src-tauri/core/wire.json, which Rust writes
 * (`LEGAREC_WIRE=1 cargo test -p legarec-core`) and wire.test.ts reads with the schemas below, none of which lets an unknown
 * field through. The real application is never opened signed in before it is published: a field read under another name
 * was seen by no test (`signed_in`, never sent, kept every session from being found again at the start).
 */
const seconds = z.number().int().nonnegative();
const count = z.number().int().nonnegative();

/** The subjects of `Kind` (notices.rs). */
const noticeKind = z.enum(['PAYMENT', 'MESSAGE', 'DEADLINE', 'CREDITOR', 'EMAIL', 'OWN_EMAIL', 'CALL', 'SYSTEM']);
/** By a banner; in the notification centre of the system alone; or in the bell of Legarec alone. */
const noticeWay = z.enum(['banner', 'centre', 'off']);
const choices = z.strictObject({
  ways: z.partialRecord(noticeKind, noticeWay),
  sound: z.boolean(),
  /** The names and the amounts are shown. */
  details: z.boolean(),
  /** Minutes before « Plus tard » says it again. */
  later: count,
});
const notice = z.strictObject({
  id: z.string(),
  kind: noticeKind,
  title: z.string(),
  body: z.string(),
  page: z.string().nullable(),
  /** Those of the bell it tells of. */
  reads: z.array(z.string()),
});

const preferences = z.strictObject({
  doNotDisturb: z.boolean(),
  /** When it ends, in seconds; null until it is turned off. */
  quietUntil: seconds.nullable(),
  notices: choices,
  startup: z.boolean(),
  /** Minutes without activity before the lock screen, on this computer. */
  lockAfter: count,
  locksWithComputer: z.boolean(),
  /** The numbers of the day on the lock screen, and in a notification when Windows locks. */
  lockFigures: z.boolean(),
  widget: z.boolean(),
  widgetOnTop: z.boolean(),
  widgetAmounts: z.boolean(),
});
const about = z.strictObject({
  version: z.string(),
  mac: z.boolean(),
  preferences,
  /** Whoever chose « Rester connecté » here last. */
  identifier: z.string().nullable(),
  /** Somebody may be signed in: the native side holds a session, the API alone knows whether it still stands. */
  signedIn: z.boolean(),
});

/** The head of an answer of the API, before its body (transport.ts). */
const head = z.strictObject({ status: z.number().int(), headers: z.array(z.tuple([z.string(), z.string()])) });
/** A file just written, known by its place among the others: a screen never handles a path. */
const saved = z.strictObject({ id: count, downloads: z.boolean() });
/** Where a menu, a link or a notification leads, with the message a `mailto:` link asks to write. */
const goal = z.strictObject({
  page: z.string(),
  letter: z.strictObject({ to: z.string(), subject: z.string(), text: z.string() }).nullable(),
});
const phone = z.strictObject({
  /** The application that opens the numbers of this computer. */
  handler: z.string().nullable(),
  /** Where Legarec is, for 3CX to start it; null on a Mac. */
  program: z.string().nullable(),
  /** When 3CX last told of a number, in seconds. */
  toldAt: seconds.nullable(),
});
/** What came of a number told by 3CX, or tried from the settings. */
const told = z.enum(['case', 'unknown', 'refused']);
const found = z.strictObject({ version: z.string() });
const progress = z.strictObject({ received: count, total: count.nullable() });
/** A line of a menu of the system; without an identifier, a separator (`MenuEntry` of packages/platform). */
const entry = z.strictObject({ id: z.string(), label: z.string(), off: z.boolean().optional() });
const call = z.strictObject({
  caseId: z.string(),
  name: z.string(),
  company: z.string(),
  phone: z.string(),
  reference: z.string(),
  siret: z.string().nullable().optional(),
  creditor: z.string(),
  last: z.string(),
  /** Told by the API of 3CX, by its application on this computer (answered there), or placed from a case. */
  source: z.enum(['pbx', 'extension', 'placed']).optional(),
});
/** The counters of the last reading before the lock, and its time in seconds. */
const lockedDay = z.strictObject({
  remindersToday: count,
  callQueue: count,
  unreadEmails: count,
  unreadSms: count,
  litigationUrgent: count,
  at: seconds,
});

/** What a server of a personal mailbox answered (`Trouble`, mailbox.rs). */
const trouble = z.enum(['UNREACHABLE', 'REFUSED', 'FAILED', 'TOO_LARGE', 'INVALID']);
/** What each server answered: null when it takes the account. */
const tried = z.strictObject({ imap: trouble.nullable(), smtp: trouble.nullable() });
const mailCard = z.strictObject({
  role: z.string(),
  phone: z.string(),
  extension: z.string(),
  /** « 20 avenue de Ségur, 75007 Paris » */
  postal: z.string(),
  /** Written under the address when the person asks for it; empty otherwise. */
  siren: z.string(),
  /** « #002B74 » */
  main: z.string(),
  accent: z.string(),
});
const mailbox = {
  firstName: z.string(),
  lastName: z.string(),
  imap: z.string(),
  smtp: z.string(),
};
const signed = {
  /** Under what is written from this mailbox; empty without one. */
  signature: z.string(),
  signReplies: z.boolean(),
  /** The signature with two colours, whose words are `signature`; null for a plain one. */
  card: mailCard.nullable(),
};
/** A personal mailbox of whoever is signed in: its password never comes back to a screen. */
const mailAccount = z.strictObject({ address: z.string(), ...mailbox, ...signed });
const mailLogin = z.strictObject({ address: z.string(), ...mailbox, password: z.string() });
/** No password: the one kept stays. */
const mailChange = z.strictObject({ ...mailbox, ...signed, password: z.string().nullable() });
const mailCount = z.strictObject({ address: z.string(), unread: count });
const mailRow = z.strictObject({
  uid: count,
  from: z.string(),
  address: z.string(),
  subject: z.string(),
  date: z.number().int().nullable(),
  unread: z.boolean(),
});
const mailPage = z.strictObject({ total: count, rows: z.array(mailRow) });
const mailMessage = z.strictObject({
  ...mailRow.omit({ unread: true }).shape,
  replyTo: z.string(),
  to: z.string(),
  text: z.string(),
  pieces: z.array(z.strictObject({ name: z.string(), size: count })),
  messageId: z.string().nullable(),
});
const mailOutgoing = z.strictObject({
  to: z.string(),
  subject: z.string(),
  text: z.string(),
  html: z.string().nullable(),
  inReplyTo: z.string().nullable(),
});

/** By the names of wire.json. */
export const wire = {
  about,
  call,
  choices,
  entry,
  found,
  goal,
  head,
  lockedDay,
  mailAccount,
  mailChange,
  mailCount,
  mailLogin,
  mailMessage,
  mailOutgoing,
  mailPage,
  notice,
  phone,
  preferences,
  progress,
  saved,
  told,
  tried,
  trouble,
};

export type About = z.infer<typeof about>;
export type Preferences = z.infer<typeof preferences>;
export type NoticeKind = z.infer<typeof noticeKind>;
export type NoticeWay = z.infer<typeof noticeWay>;
export type NoticeChoices = z.infer<typeof choices>;
export type Notice = z.infer<typeof notice>;
export type Head = z.infer<typeof head>;
export type Saved = z.infer<typeof saved>;
export type Goal = z.infer<typeof goal>;
export type Phone = z.infer<typeof phone>;
export type Told = z.infer<typeof told>;
export type Found = z.infer<typeof found>;
export type Progress = z.infer<typeof progress>;
export type Call = z.infer<typeof call>;
export type LockedDay = z.infer<typeof lockedDay>;
export type Trouble = z.infer<typeof trouble>;
export type Tried = z.infer<typeof tried>;
export type MailCard = z.infer<typeof mailCard>;
export type MailAccount = z.infer<typeof mailAccount>;
export type MailLogin = z.infer<typeof mailLogin>;
export type MailChange = z.infer<typeof mailChange>;
export type MailCount = z.infer<typeof mailCount>;
export type MailRow = z.infer<typeof mailRow>;
export type MailPage = z.infer<typeof mailPage>;
export type MailMessage = z.infer<typeof mailMessage>;
export type MailOutgoing = z.infer<typeof mailOutgoing>;
