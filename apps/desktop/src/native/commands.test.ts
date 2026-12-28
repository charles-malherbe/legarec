// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import samples from '../../src-tauri/core/wire.json';
import { asked, forgetNative } from '../testing/native';
import { native } from './bridge';
import { wire } from './wire';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
afterEach(forgetNative);

/**
 * The commands as the Rust sources declare them (28/12/2026). Nothing opens the real application signed in before it is
 * published: a command renamed, an argument misspelt or a command never registered would be found by a colleague. Tauri
 * gives the arguments of the screens, in camelCase, to the parameters of the same name in snake_case.
 */
const folder = new URL('../../src-tauri/src/', import.meta.url);
const rust = readdirSync(folder)
  .filter((name) => name.endsWith('.rs'))
  .map((name) => readFileSync(new URL(name, folder), 'utf8'))
  .join('\n');

/** What Tauri gives by itself: the application, the window that asks, the request with its raw body. */
const GIVEN = /^(?:AppHandle|WebviewWindow|Request<'_>)$/u;
const camel = (name: string) => name.replace(/_(\w)/gu, (_, letter: string) => letter.toUpperCase());

/** `a: A, b: Option<B>` at the first level: a comma inside a type separates nothing. */
function parameters(text: string): { name: string; optional: boolean }[] {
  const found: { name: string; optional: boolean }[] = [];
  let [depth, start] = [0, 0];
  const take = (end: number) => {
    const [name, ...type] = text.slice(start, end).trim().split(':');
    const kind = type.join(':').trim();
    if (name && kind && !GIVEN.test(kind)) found.push({ name: camel(name.trim()), optional: kind.startsWith('Option<') });
    start = end + 1;
  };
  [...text].forEach((letter, at) => {
    if ('<[('.includes(letter)) depth += 1;
    if ('>])'.includes(letter)) depth -= 1;
    if (letter === ',' && depth === 0) take(at);
  });
  take(text.length);
  return found;
}

const declared = new Map(
  [...rust.matchAll(/#\[tauri::command\]\s*pub (?:async )?fn (\w+)\s*\(([^)]*)\)\s*(?:->|\{)/gu)].map(([, name, given]) => [name!, parameters(given!)]),
);
const registered = [...(/generate_handler!\[([^\]]*)\]/u.exec(rust)?.[1] ?? '').matchAll(/(\w+),?\s*$/gmu)].map(([, name]) => name!);

const login = wire.mailLogin.parse(samples.mailLogin[0]);
/** One call of each function of the bridge: a new one without a line here does not compile. */
const calls: { [Name in keyof typeof native]: Parameters<(typeof native)[Name]> } = {
  about: [],
  ready: [],
  placeMaximize: [[0, 0, 46, 32]],
  paint: [[17, 24, 39]],
  theme: ['dark'],
  keepIdentifier: ['camille.laurent'],
  saveFile: ['facture.pdf', new Uint8Array([1])],
  openFile: [0],
  showFile: [0],
  print: [],
  openExternal: ['https://www.legarec.fr'],
  notify: ['Titre', 'Texte'],
  noticeAct: ['n-1', 'later'],
  noticeChoices: [wire.choices.parse(samples.choices[1])],
  noticeTry: [],
  noticeAllowed: [],
  noticeSettings: [],
  quiet: [true, null],
  openCase: ['c-1042'],
  openPage: ['/relances'],
  takePage: [],
  writeTo: ['contact@exemple.fr'],
  copySecret: ['un secret'],
  dismiss: [],
  search: [],
  fit: [320],
  tellWindows: ['session'],
  contextMenu: ['case', 'c-1042'],
  lockAfter: [{ lockAfter: 15, locksWithComputer: true, lockFigures: true }],
  lockedDay: [],
  widget: [{ widget: true, widgetOnTop: false, widgetAmounts: false }],
  choose: [samples.entry],
  currentCall: [],
  takeCall: [true],
  endCall: [],
  dial: ['+33102030405', wire.call.parse(samples.call[2])],
  phone: [],
  tryCall: ['+33102030405'],
  mailAccounts: ['u-1'],
  mailAdd: ['u-1', login],
  mailTest: ['u-1', login],
  mailUnread: ['u-1'],
  mailChange: ['u-1', login.address, wire.mailChange.parse(samples.mailChange[0])],
  mailRemove: ['u-1', login.address],
  mailPage: ['u-1', login.address, 1],
  mailMessage: ['u-1', login.address, 42],
  mailPiece: ['u-1', login.address, 42, 0],
  mailSend: ['u-1', login.address, wire.mailOutgoing.parse(samples.mailOutgoing[0])],
  choosePhoneApp: [],
  checkUpdate: [],
  downloadUpdate: [],
  installUpdate: [],
};
/** Asked by transport.ts, with the request itself. */
const NETWORK = ['request', 'leave'];

describe('the commands of the native side, as Rust declares them', () => {
  it('registers every command it declares, and nothing else', () => {
    expect(declared.size).toBeGreaterThan(50);
    expect([...registered].sort()).toEqual([...declared.keys()].sort());
  });

  it.each(Object.entries(calls))('asks « %s » by a name and with arguments the native side knows', async (name, given) => {
    await (native[name as keyof typeof native] as (...args: unknown[]) => unknown)(...given);
    expect(asked).toHaveLength(1);
    const { command, args } = asked[0]!;
    const known = declared.get(command);
    expect(known, command).toBeDefined();
    // A raw body (a file) has no named argument: its name goes in a header.
    const sent = args instanceof Uint8Array ? [] : Object.keys((args ?? {}) as object);
    expect(sent.filter((key) => !known!.some((parameter) => parameter.name === key))).toEqual([]);
    expect(known!.filter((parameter) => !parameter.optional && !sent.includes(parameter.name) && !(args instanceof Uint8Array))).toEqual([]);
  });

  it('reaches every command from the bridge or the network, and from nowhere else', async () => {
    for (const [name, given] of Object.entries(calls)) await (native[name as keyof typeof native] as (...args: unknown[]) => unknown)(...given);
    expect([...new Set([...asked.map(({ command }) => command), ...NETWORK])].sort()).toEqual([...declared.keys()].sort());
    const screens = new URL('../', import.meta.url);
    const asking = (readdirSync(screens, { recursive: true }) as string[])
      .filter((name) => /\.tsx?$/u.test(name) && !/\.test\.|^(?:testing|dev)[\\/]/u.test(name))
      .filter((name) => /\binvoke[<(]/u.test(readFileSync(new URL(name, screens), 'utf8')));
    expect(asking.map((name) => name.replaceAll('\\', '/')).sort()).toEqual(['native/bridge.ts', 'native/transport.ts']);
  });
});
