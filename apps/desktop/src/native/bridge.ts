import type { MenuEntry } from '@legarec/platform';
import type { ThemeChoice } from '@legarec/tokens';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';

/** The commands of the native side (src-tauri/src/commands.rs, update.rs), in one place. */
export interface About {
  version: string;
  mac: boolean;
  preferences: Preferences;
  /** Whoever chose « Rester connecté » here last. */
  identifier: string | null;
  /** Somebody may be signed in: the native side holds a session, the API alone knows whether it still stands. */
  signedIn: boolean;
}
/** The subjects of `Kind` (src-tauri/core/src/notices.rs). */
export type NoticeKind = 'PAYMENT' | 'MESSAGE' | 'DEADLINE' | 'CREDITOR' | 'EMAIL' | 'OWN_EMAIL' | 'CALL' | 'SYSTEM';
/** By a banner; in the notification centre of the system alone; or in the bell of Legarec alone. */
export type NoticeWay = 'banner' | 'centre' | 'off';
export type NoticeAct = 'open' | 'read' | 'later';
export interface NoticeChoices {
  ways: Partial<Record<NoticeKind, NoticeWay>>;
  sound: boolean;
  /** The names and the amounts are shown. */
  details: boolean;
  /** Minutes before « Plus tard » says it again. */
  later: number;
}
export interface Notice {
  id: string;
  kind: NoticeKind;
  title: string;
  body: string;
  page: string | null;
  /** Those of the bell it tells of. */
  reads: string[];
}
export interface Preferences {
  doNotDisturb: boolean;
  /** When it ends, in seconds; null until it is turned off. */
  quietUntil: number | null;
  notices: NoticeChoices;
  startup: boolean;
  /** Minutes without activity before the lock screen, on this computer. */
  lockAfter: number;
  locksWithComputer: boolean;
  /** The numbers of the day on the lock screen, and in a notification when Windows locks. */
  lockFigures: boolean;
  widget: boolean;
  widgetOnTop: boolean;
  widgetAmounts: boolean;
}
export type LockChoice = Pick<Preferences, 'lockAfter' | 'locksWithComputer' | 'lockFigures'>;
export type WidgetChoice = Pick<Preferences, 'widget' | 'widgetOnTop' | 'widgetAmounts'>;
/** The counters of the last reading before the lock, and its time in seconds. */
export interface LockedDay {
  remindersToday: number;
  callQueue: number;
  unreadEmails: number;
  unreadSms: number;
  litigationUrgent: number;
  at: number;
}
/** A file just written, known by its place among the others: a screen never handles a path. */
export interface Saved {
  id: number;
  downloads: boolean;
}
export interface Call {
  caseId: string;
  name: string;
  company: string;
  phone: string;
  reference: string;
  siret?: string | null;
  creditor: string;
  last: string;
  /** Told by the API of 3CX, by its application on this computer (answered there), or placed from a case. */
  source?: 'pbx' | 'extension' | 'placed';
}
/** Where a menu, a link or a notification leads, with the message a `mailto:` link asks to write. */
export interface Goal {
  page: string;
  letter: { to: string; subject: string; text: string } | null;
}
/** A personal mailbox of whoever is signed in: its password never comes back to a screen. */
export interface MailAccount {
  address: string;
  firstName: string;
  lastName: string;
  imap: string;
  smtp: string;
  /** Under what is written from this mailbox; empty without one. */
  signature: string;
  signReplies: boolean;
  /** The signature with two colours, whose words are `signature`; null for a plain one. */
  card: MailCard | null;
}
export interface MailCard {
  role: string;
  phone: string;
  extension: string;
  /** « 20 avenue de Ségur, 75007 Paris » */
  postal: string;
  /** Written under the address when the person asks for it; empty otherwise. */
  siren: string;
  /** Of an address of the firm only. */
  /** « #002B74 » */
  main: string;
  accent: string;
}
export interface MailRow {
  uid: number;
  from: string;
  address: string;
  subject: string;
  date: number | null;
  unread: boolean;
}
export type MailLogin = Pick<MailAccount, 'address' | 'firstName' | 'lastName' | 'imap' | 'smtp'> & { password: string };
export interface MailMessage extends Omit<MailRow, 'unread'> {
  replyTo: string;
  to: string;
  text: string;
  pieces: { name: string; size: number }[];
  messageId: string | null;
}
/** What each server answered: null when it takes the account. */
export interface Tried {
  imap: string | null;
  smtp: string | null;
}
export interface Phone {
  /** The application that opens the numbers of this computer. */
  handler: string | null;
  /** Where Legarec is, for 3CX to start it; null on a Mac. */
  program: string | null;
  /** When 3CX last told of a number, in seconds. */
  toldAt: number | null;
}

/** Nothing here waits for an answer that a screen would show: a refusal is that of the system, already said by it. */
const tell = (command: string, args?: Record<string, unknown>) => void invoke(command, args).catch(() => undefined);

export const native = {
  about: () => invoke<Omit<About, 'signedIn'> & { signed_in: boolean }>('about').then(({ signed_in: signedIn, ...about }) => ({ ...about, signedIn })),
  ready: () => tell('ready'),
  placeMaximize: (place: [number, number, number, number]) => tell('place_maximize', { place }),
  paint: ([red, green, blue]: [number, number, number]) => tell('paint', { red, green, blue }),
  theme: (choice: ThemeChoice) => tell('theme', { choice }),
  keepIdentifier: (identifier: string | null) => tell('keep_identifier', { identifier }),
  /** Null when the person gives up in « Enregistrer sous ». */
  saveFile: (name: string, content: Uint8Array) => invoke<Saved | null>('save_file', content, { headers: { 'x-name': encodeURIComponent(name) } }),
  openFile: (id: number) => tell('open_file', { id }),
  showFile: (id: number) => tell('show_file', { id }),
  print: () => invoke<void>('print_page'),
  openExternal: (url: string) => tell('open_external', { url }),
  notify: (title: string, body: string) => invoke<boolean>('notify', { title, body }),
  noticeAct: (id: string, act: NoticeAct) => tell('notice_act', { id, act }),
  noticeChoices: (choices: NoticeChoices) => tell('notice_choices', { choices }),
  noticeTry: () => invoke<boolean>('notice_try'),
  /** Null when the system does not say. */
  noticeAllowed: () => invoke<boolean | null>('notice_allowed'),
  noticeSettings: () => tell('notice_settings'),
  /** « Ne pas déranger »; `until` in seconds, null until it is turned off. */
  quiet: (on: boolean, until: number | null) => tell('quiet', { on, until }),
  openCase: (key: string) => tell('open_case', { key }),
  openPage: (page: string) => tell('open_page', { page }),
  takePage: () => invoke<Goal | null>('take_page'),
  /** The form of a message, in the main window. */
  writeTo: (address: string) => tell('write_to', { address }),
  copySecret: (value: string) => invoke<boolean>('copy_secret', { value }),
  dismiss: () => tell('dismiss'),
  search: () => tell('search'),
  fit: (height: number) => tell('fit', { height }),
  tellWindows: (channel: string) => tell('tell', { channel }),
  contextMenu: (kind: 'text' | 'edit' | 'case' | 'phone' | 'email', key?: string) => tell('context_menu', { kind, key }),
  lockAfter: ({ lockAfter, locksWithComputer, lockFigures }: LockChoice) =>
    tell('lock_after', { minutes: lockAfter, withComputer: locksWithComputer, figures: lockFigures }),
  /** Null while nothing was read, once signed out, or when the choice of this computer is to show none. */
  lockedDay: () => invoke<LockedDay | null>('locked_day'),
  widget: ({ widget, widgetOnTop, widgetAmounts }: WidgetChoice) => tell('widget', { shown: widget, onTop: widgetOnTop, amounts: widgetAmounts }),
  /** A menu of the system for what a screen shows; it answers with the line chosen. */
  choose: (entries: MenuEntry[]) => invoke<string | null>('choose', { entries }),
  currentCall: () => invoke<Call | null>('current_call'),
  takeCall: (answered: boolean) => invoke('take_call', { answered }),
  endCall: () => tell('end_call'),
  /** « +33612345678 », and the case whose window of a call opens. */
  dial: (phone: string, call: Call | null) => tell('dial', { phone, call }),
  phone: () => invoke<Phone>('phone'),
  tryCall: (phone: string) => invoke<'case' | 'unknown' | 'refused'>('try_call', { phone }),
  mailAccounts: (owner: string) => invoke<MailAccount[]>('mail_accounts', { owner }),
  /** Added only when both servers take it. */
  mailAdd: (owner: string, account: MailLogin) => invoke<Tried>('mail_add', { owner, account }),
  /** Nothing is kept. An empty password: the one kept for this address. */
  mailTest: (owner: string, account: MailLogin) => invoke<Tried>('mail_test', { owner, account }),
  /** The messages not read, of the mailboxes that answer. */
  mailUnread: (owner: string) => invoke<{ address: string; unread: number }[] | null>('mail_unread', { owner }),
  /** No password: the one kept stays. */
  mailChange: (owner: string, address: string, change: Omit<MailAccount, 'address'> & { password: string | null }) =>
    invoke<Tried>('mail_change', { owner, address, change }),
  mailRemove: (owner: string, address: string) => invoke<boolean>('mail_remove', { owner, address }),
  mailPage: (owner: string, address: string, page: number) => invoke<{ total: number; rows: MailRow[] }>('mail_page', { owner, address, page }),
  mailMessage: (owner: string, address: string, uid: number) => invoke<MailMessage>('mail_message', { owner, address, uid }),
  mailPiece: (owner: string, address: string, uid: number, at: number) => invoke<Saved | null>('mail_piece', { owner, address, uid, at }),
  mailSend: (owner: string, address: string, outgoing: { to: string; subject: string; text: string; html: string | null; inReplyTo: string | null }) =>
    invoke<void>('mail_send', { owner, address, outgoing }),
  choosePhoneApp: () => tell('choose_phone_app'),
  checkUpdate: () => invoke<{ version: string } | null>('check_update'),
  downloadUpdate: () => invoke('download_update'),
  installUpdate: () => invoke('install_update'),
};

export const appWindow = () => getCurrentWebviewWindow();

/** Listens to what the native side says to this window, or to all of them; never to what it says to another one. */
export function onNative<T>(event: string, listener: (payload: T) => void): () => void {
  const listening = appWindow().listen<T>(event, ({ payload }) => listener(payload));
  return () => void listening.then((stop) => stop()).catch(() => undefined);
}
