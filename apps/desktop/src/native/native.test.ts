import { STANDARD_DISPLAY } from '@legarec/contracts';
import { api, nativeHost, setNativeHost } from '@legarec/platform';
import { applyDisplay } from '@legarec/tokens';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { answerOf, answers, asked, forgetNative, say } from '../testing/native';
import { WindowChannel } from './channel';
import { caseOf, colourOf, followTheTheme, menuFor } from './feel';
import { installHost, onSaved } from './host';
import { askEarly, nobodyIsThere, linkNow, send } from './transport';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
const browserChannel = globalThis.BroadcastChannel;
afterEach(() => {
  forgetNative();
  setNativeHost(null);
  globalThis.BroadcastChannel = browserChannel;
});

describe('the network, by the native side', () => {
  it('sends a change of a screen with its key, and reads the answer', async () => {
    installHost();
    let headers: Record<string, string> = {};
    answers.request = (_, options) => {
      headers = options!.headers;
      return answerOf(200, { name: 'Bâtiplus' });
    };
    await expect(api(z.object({ name: z.string() }), '/cases/1?x=é', { method: 'POST', body: { a: 1 } })).resolves.toEqual({ name: 'Bâtiplus' });
    expect(headers).toMatchObject({ 'x-method': 'POST', 'x-path': '/cases/1?x=%C3%A9', 'x-kind': 'application/json' });
    expect(headers['x-key']).toMatch(/^[0-9a-f-]{36}$/u);
    expect(headers).not.toHaveProperty('x-quiet');
    expect(new TextDecoder().decode(asked[0]!.args as Uint8Array)).toBe('{"a":1}');
    expect(linkNow().online).toBe(true);
  });
  it('reads an answer without a body, and one come as numbers', async () => {
    answers.request = () => answerOf(204);
    expect((await send('/x', {})).status).toBe(204);
    answers.request = () => [...new Uint8Array(answerOf(200, [1]))];
    await expect((await send('/x', {})).json()).resolves.toEqual([1]);
  });
  it('fails as a browser does without a network, and says so', async () => {
    answers.request = () => Promise.reject(new Error('NETWORK'));
    await expect(send('/x', {})).rejects.toThrow(TypeError);
    expect(linkNow().online).toBe(false);
  });
  it('lets go of a request nobody waits for any more, and tells the native side to stop reading', async () => {
    let number: string | undefined;
    answers.request = (_, options) => {
      number = options!.headers['x-id'];
      return new Promise(() => undefined);
    };
    const left = new AbortController();
    const waiting = send('/x', { signal: left.signal });
    await vi.waitFor(() => expect(number).toMatch(/^\d+$/u));
    left.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    expect(asked.at(-1)).toEqual({ command: 'leave', args: { number: Number(number) } });
  });
  it('never gives up a change, nor numbers a reading nobody can give up', async () => {
    const seen: (string | undefined)[] = [];
    answers.request = (_, options) => {
      seen.push(options!.headers['x-id']);
      return answerOf(200, {});
    };
    await send('/x', {});
    const left = new AbortController();
    await send('/x', { method: 'POST', body: '{}', signal: left.signal });
    await send('/x', { signal: left.signal });
    // Given up once answered: nothing is left to stop.
    left.abort();
    expect(seen.slice(0, 2)).toEqual([undefined, undefined]);
    expect(seen[2]).toMatch(/^\d+$/u);
    expect(asked.map(({ command }) => command)).toEqual(['request', 'request', 'request']);
  });
  it('gives what was asked early once, then asks again', async () => {
    let answer = 0;
    answers.request = () => answerOf(200, [++answer]);
    askEarly(['/shell']);
    await expect((await send('/shell', {})).json()).resolves.toEqual([1]);
    await expect((await send('/shell', {})).json()).resolves.toEqual([2]);
    expect(asked).toHaveLength(2);
  });
  it('knows by itself that nobody is there, without the network, and only once', async () => {
    answers.request = () => answerOf(200, { userId: 'u1' });
    nobodyIsThere();
    expect((await send('/auth/session', {})).status).toBe(401);
    expect(asked).toHaveLength(0);
    expect((await send('/auth/session', {})).status).toBe(200);
    nobodyIsThere();
    await send('/auth/login', { method: 'POST' });
    expect((await send('/auth/session', {})).status).toBe(200);
  });
  it('forgets what was asked early once somebody signs in, or something changes', async () => {
    let answer = 0;
    answers.request = () => answerOf(200, [++answer]);
    askEarly(['/auth/session', '/shell']);
    await send('/auth/login', { method: 'POST' });
    await expect((await send('/shell', {})).json()).resolves.toEqual([4]);
  });
});

describe('the windows between them', () => {
  it('hears the other windows, never itself', () => {
    const channel = new WindowChannel('legarec-session');
    const heard = vi.fn();
    channel.onmessage = heard;
    say('channel', ['main', 'legarec-session']);
    say('channel', ['dossier-1', 'legarec-activity']);
    expect(heard).not.toHaveBeenCalled();
    say('channel', ['dossier-1', 'legarec-session']);
    expect(heard).toHaveBeenCalledOnce();
    channel.postMessage();
    expect(asked).toContainEqual({ command: 'tell', args: { channel: 'legarec-session' } });
  });
});

describe('the theme', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });
  it('is that of the menus of the system, and « Système » follows it at once', async () => {
    let dark = false;
    let changed = () => {};
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (media) =>
        ({
          media,
          get matches() {
            return dark;
          },
          addEventListener: (_: string, listener: () => void) => void (changed = listener),
        }) as unknown as MediaQueryList,
    );
    const root = document.documentElement;
    const turns = (now: boolean) => {
      dark = now;
      changed();
    };
    followTheTheme();
    turns(true);
    expect(root.dataset.theme).toBe('dark');
    applyDisplay('light', STANDARD_DISPLAY);
    await vi.waitFor(() => expect(asked).toEqual(['system', 'light'].map((choice) => ({ command: 'theme', args: { choice } }))));
    turns(false);
    turns(true);
    expect(root.dataset.theme).toBe('light');
  });
});

describe('files', () => {
  it('open with the program of the computer once written, and say so when the disk refuses', async () => {
    installHost();
    answers.save_file = () => ({ id: 7, downloads: true });
    await nativeHost()!.openFile(new Blob(['a']), 'courrier.pdf');
    expect(asked.at(-1)).toEqual({ command: 'open_file', args: { id: 7 } });
    // Whoever gives up in « Enregistrer sous » opens nothing.
    answers.save_file = () => null;
    asked.length = 0;
    await nativeHost()!.openFile(new Blob(['a']), 'courrier.pdf');
    expect(asked.map((item) => item.command)).toEqual(['save_file']);
    const told = new Promise((resolve) => onSaved(resolve));
    answers.save_file = () => Promise.reject(new Error('DISK'));
    await nativeHost()!.openFile(new Blob(['a']), 'courrier.pdf');
    await expect(told).resolves.toBeNull();
  });
  it('answers with the line chosen in the menu of the system', async () => {
    installHost();
    answers.choose = () => 'open';
    await expect(nativeHost()!.menu([{ id: 'open', label: 'Ouvrir' }])).resolves.toBe('open');
  });
  it('are written by the system, which gives the name taken', async () => {
    installHost();
    answers.save_file = () => ({ id: 3, downloads: true });
    const taken = new Promise((resolve) => onSaved(resolve));
    const { saveFile } = await import('@legarec/platform');
    saveFile(new Blob(['a']), 'export.csv');
    await expect(taken).resolves.toEqual({ id: 3, downloads: true });
  });
  it('say it when the disk refuses, and nothing when the person gives up', async () => {
    installHost();
    const said: unknown[] = [];
    onSaved((file) => said.push(file));
    const { saveFile } = await import('@legarec/platform');
    answers.save_file = () => null;
    saveFile(new Blob(['a']), 'export.csv');
    await vi.waitFor(() => expect(asked.filter(({ command }) => command === 'save_file')).toHaveLength(1));
    answers.save_file = () => Promise.reject('DISK');
    saveFile(new Blob(['a']), 'export.csv');
    await vi.waitFor(() => expect(said).toEqual([null]));
  });
});

describe('a right click', () => {
  const page = document.createElement('div');
  page.innerHTML =
    '<input id="field"><p id="text">Texte</p><table><tr><td><a href="/debiteurs/0193-ab">Bâtiplus</a></td><td id="cell">1</td></tr></table><a id="new" href="/debiteurs/nouveau">Nouveau</a>';
  it.each([
    ['#field', '', ['edit']],
    ['#text', 'Texte', ['text']],
    ['#text', '04 72 18 45 90', ['phone', '+33472184590']],
    ['#text', 'compta@batiplus.fr', ['email', 'compta@batiplus.fr']],
    ['#text', '51233487100088', ['text']],
    ['#text', '', null],
    ['#cell', '', ['case', '0193-ab']],
    ['#new', '', null],
  ])('%s « %s »', (selector, selection, menu) => expect(menuFor(page.querySelector(selector)!, selection)).toEqual(menu));
  it('knows the page of a case', () => {
    expect(caseOf('/debiteurs/51233487100088')).toBe('51233487100088');
    expect(caseOf('/debiteurs')).toBeUndefined();
    expect(caseOf('/debiteurs/import')).toBeUndefined();
  });
});

describe('the colour of the window', () => {
  it('is the one of the page, when it is a plain one', () => {
    expect(colourOf('rgb(17, 24, 39)')).toEqual([17, 24, 39]);
    expect(colourOf('rgba(0, 0, 0, 0)')).toBeNull();
  });
});
