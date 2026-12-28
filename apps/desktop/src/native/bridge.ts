import type { MenuEntry } from '@legarec/platform';
import type { ThemeChoice } from '@legarec/tokens';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type {
  About,
  Call,
  Found,
  Goal,
  LockedDay,
  MailAccount,
  MailChange,
  MailCount,
  MailLogin,
  MailMessage,
  MailOutgoing,
  MailPage,
  NoticeChoices,
  Phone,
  Preferences,
  Saved,
  Told,
  Tried,
} from './wire';

/**
 * The commands of the native side (src-tauri/src/commands.rs, notices.rs, mail.rs, phone.rs, update.rs), in one place. What
 * they answer and what they are given is described once, in wire.ts, and checked against what Rust writes (wire.test.ts);
 * their names and those of their arguments are checked against the Rust sources (commands.test.ts).
 */
export type {
  About,
  Call,
  Goal,
  LockedDay,
  MailAccount,
  MailCard,
  MailLogin,
  MailMessage,
  MailRow,
  Notice,
  NoticeChoices,
  NoticeKind,
  NoticeWay,
  Phone,
  Preferences,
  Saved,
  Tried,
} from './wire';
export type NoticeAct = 'open' | 'read' | 'later';
export type LockChoice = Pick<Preferences, 'lockAfter' | 'locksWithComputer' | 'lockFigures'>;
export type WidgetChoice = Pick<Preferences, 'widget' | 'widgetOnTop' | 'widgetAmounts'>;

/** Nothing here waits for an answer that a screen would show: a refusal is that of the system, already said by it. */
const tell = (command: string, args?: Record<string, unknown>) => void invoke(command, args).catch(() => undefined);

export const native = {
  about: () => invoke<About>('about'),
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
  tryCall: (phone: string) => invoke<Told>('try_call', { phone }),
  mailAccounts: (owner: string) => invoke<MailAccount[]>('mail_accounts', { owner }),
  /** Added only when both servers take it. */
  mailAdd: (owner: string, account: MailLogin) => invoke<Tried>('mail_add', { owner, account }),
  /** Nothing is kept. An empty password: the one kept for this address. */
  mailTest: (owner: string, account: MailLogin) => invoke<Tried>('mail_test', { owner, account }),
  /** The messages not read, of the mailboxes that answer. */
  mailUnread: (owner: string) => invoke<MailCount[] | null>('mail_unread', { owner }),
  /** No password: the one kept stays. */
  mailChange: (owner: string, address: string, change: MailChange) => invoke<Tried>('mail_change', { owner, address, change }),
  mailRemove: (owner: string, address: string) => invoke<boolean>('mail_remove', { owner, address }),
  mailPage: (owner: string, address: string, page: number) => invoke<MailPage>('mail_page', { owner, address, page }),
  mailMessage: (owner: string, address: string, uid: number) => invoke<MailMessage>('mail_message', { owner, address, uid }),
  mailPiece: (owner: string, address: string, uid: number, at: number) => invoke<Saved | null>('mail_piece', { owner, address, uid, at }),
  mailSend: (owner: string, address: string, outgoing: MailOutgoing) => invoke<void>('mail_send', { owner, address, outgoing }),
  choosePhoneApp: () => tell('choose_phone_app'),
  checkUpdate: () => invoke<Found | null>('check_update'),
  downloadUpdate: () => invoke('download_update'),
  installUpdate: () => invoke('install_update'),
};

export const appWindow = () => getCurrentWebviewWindow();

/** Listens to what the native side says to this window, or to all of them; never to what it says to another one. */
export function onNative<T>(event: string, listener: (payload: T) => void): () => void {
  const listening = appWindow().listen<T>(event, ({ payload }) => listener(payload));
  return () => void listening.then((stop) => stop()).catch(() => undefined);
}
