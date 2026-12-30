import { appWindow, native, onNative } from './bridge';

/**
 * `BroadcastChannel` between the windows of the application, by the native side: the engine of macOS does not promise it
 * between two windows. Only what the portal uses (session.ts, idle.ts): a word without content, told to the others.
 */
export class WindowChannel {
  onmessage: ((event: MessageEvent) => void) | null = null;
  readonly #stop: () => void;
  constructor(readonly name: string) {
    const own = appWindow().label;
    this.#stop = onNative<[string, string]>('channel', ([from, channel]) => {
      if (channel === name && from !== own) this.onmessage?.(new MessageEvent('message', { data: null }));
    });
  }
  postMessage(): void {
    native.tellWindows(this.name);
  }
  close(): void {
    this.#stop();
  }
}
