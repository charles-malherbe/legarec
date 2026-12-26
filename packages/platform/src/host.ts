/** The case a call is placed from: what the window of the call shows, and the case its result is noted on. */
export interface CallCase {
  caseId: string;
  name: string;
  company: string;
  reference: string;
  siret?: string | null;
  creditor: string;
}
/** A line of a menu of the system; without an identifier, a separator. */
export interface MenuEntry {
  id: string;
  label: string;
  off?: boolean;
}
/**
 * What the desktop application (apps/desktop, Tauri) does in place of the browser: the network, whose session stays in the
 * native side, the phone, the notifications, the files and the links. Nothing is set on the portals: the browser does it all.
 */
export interface NativeHost {
  /** Sends a request to the API; `path` starts with « / ». The answer is that of `fetch`, without its cookies. */
  send: (path: string, init: RequestInit) => Promise<Response>;
  startCall: (phone: string, from?: CallCase) => void;
  /** Copied out of the clipboard history, and forgotten after a minute. */
  copySecret: (value: string) => Promise<void>;
  notify: (title: string, body: string) => Promise<boolean>;
  saveFile: (blob: Blob, fileName: string) => void;
  openExternal: (url: string) => void;
  /** The menu of a right click, drawn by the system: the line chosen, or null. */
  menu: (entries: MenuEntry[]) => Promise<string | null>;
  /** Saves a file as `saveFile` does, then opens it with the program of the computer: Word, the PDF reader. */
  openFile: (blob: Blob, fileName: string) => Promise<void>;
  /** Opens the print window of the system for what the page shows in print (`@media print`). */
  print: () => Promise<void>;
  /** « Rester connecté »: the « Identifiant » to propose at the next sign-in on this computer; null forgets it. */
  identifier: () => string | null;
  keepIdentifier: (value: string | null) => void;
  /** The address of the portal, for the links given to someone else: the page itself is served by the application. */
  portalOrigin: string;
}

let host: NativeHost | null = null;
/** Once, before the first screen; null gives the browser back (tests). */
export function setNativeHost(value: NativeHost | null): void {
  host = value;
}
export const nativeHost = (): NativeHost | null => host;

/** The address of the portal, to write a link that another person opens. */
export const portalOrigin = (): string => host?.portalOrigin ?? window.location.origin;

/**
 * A security key signs for the address of the page: that of the portal, never that of an application. There, the code of the
 * authentication application and the backup codes stay.
 */
export const securityKeysAvailable = (): boolean => host === null;
