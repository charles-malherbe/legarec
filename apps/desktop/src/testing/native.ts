import { vi } from 'vitest';

/** The native side of the tests: what is asked of it, what it answers, and the events it tells. */
type Answer = (args: never, options?: { headers: Record<string, string> }) => unknown;
export const answers: Record<string, Answer> = {};
export const asked: { command: string; args: unknown }[] = [];
const listeners = new Map<string, Set<(event: { payload: unknown }) => void>>();

export const invoke = vi.fn(async (command: string, args?: unknown, options?: { headers: Record<string, string> }) => {
  asked.push({ command, args });
  return (await answers[command]?.(args as never, options)) ?? null;
});
export const say = (event: string, payload?: unknown) => {
  for (const listener of listeners.get(event) ?? []) listener({ payload });
};
export const windowOf = (label: string) => ({
  label,
  listen: async (event: string, listener: (event: { payload: unknown }) => void) => {
    const known = listeners.get(event) ?? new Set();
    listeners.set(event, known.add(listener));
    return () => void known.delete(listener);
  },
  isMaximized: async () => false,
  minimize: async () => void asked.push({ command: 'minimize', args: null }),
  toggleMaximize: async () => void asked.push({ command: 'maximize', args: null }),
  close: async () => void asked.push({ command: 'close', args: null }),
});
export function forgetNative(): void {
  asked.length = 0;
  listeners.clear();
  for (const command of Object.keys(answers)) delete answers[command];
}

/** An answer as the native side writes it (commands.rs, `request`). */
export function answerOf(status: number, body: unknown = null, headers: [string, string][] = [['content-type', 'application/json']]): ArrayBuffer {
  const head = new TextEncoder().encode(JSON.stringify({ status, headers }));
  const content = body === null ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body));
  const bytes = new Uint8Array(4 + head.length + content.length);
  new DataView(bytes.buffer).setUint32(0, head.length, true);
  bytes.set(head, 4);
  bytes.set(content, 4 + head.length);
  return bytes.buffer;
}
