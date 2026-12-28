import { worker } from '@legarec/espace/src/mocks/browser';
import { emit } from '@tauri-apps/api/event';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import type { About, LockedDay, MailAccount, MailChange, MailLogin, MailMessage, MailPage, MailRow, Phone, Saved, Told, Tried } from '../native/wire';

/**
 * Development only: the screens of the application in a browser, over the simulated API of the portal. `?fenetre=appel`
 * plays another window, `?mac` the other system. `window.tauri` holds what was asked of the native side, and says its events.
 * Each answer has the type of the contract (wire.ts): a name the native side does not write is refused here too.
 */
export async function simulate(): Promise<void> {
  const asked = new URLSearchParams(window.location.search);
  mockWindows(asked.get('fenetre') ?? 'main', 'recherche', 'appel', 'widget');
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true });
  const calls: { command: string; args: unknown }[] = [];
  const mac = asked.has('mac');
  let call: unknown = null;
  const mail = mailbox(asked.has('boite') ? Number(asked.get('boite')) || 1 : 0);
  mockIPC(
    (command, args) => {
      calls.push({ command, args });
      if (command === 'about')
        return {
          version: '1.0.11',
          mac,
          preferences: {
            doNotDisturb: false,
            quietUntil: null,
            notices: { ways: { CALL: 'centre' }, sound: true, details: true, later: 10 },
            startup: true,
            lockAfter: 30,
            locksWithComputer: true,
            lockFigures: true,
            widget: false,
            widgetOnTop: true,
            widgetAmounts: asked.has('montants'),
          },
          identifier: asked.get('identifiant'),
          signedIn: true,
        } satisfies About;
      if (command === 'current_call') return call;
      if (command === 'locked_day')
        return {
          remindersToday: 7,
          callQueue: 24,
          unreadEmails: 3,
          unreadSms: 0,
          litigationUrgent: 1,
          at: Math.floor(Date.now() / 1000) - 60,
        } satisfies LockedDay;
      if (command === 'check_update') return null;
      if (command === 'notify' || command === 'notice_try') return true;
      if (command === 'notice_allowed') return !asked.has('bloquees');
      if (command === 'phone')
        return {
          handler: asked.get('telephone') ?? '3CX',
          program: mac ? null : 'C:\\Users\\Accueil\\AppData\\Local\\Legarec\\Legarec.exe',
          toldAt: null,
        } satisfies Phone;
      if (command === 'try_call') return 'case' satisfies Told;
      if (command.startsWith('mail_')) return mail(command, args as Record<string, unknown>);
      if (command === 'save_file') return { id: 0, downloads: true } satisfies Saved;
      if (command === 'plugin:window|is_maximized') return false;
      return null;
    },
    { shouldMockEvents: true },
  );
  // The mock hides the headers of a request, which hold its path and its method: answered before it.
  const mocked = window.__TAURI_INTERNALS__.invoke;
  window.__TAURI_INTERNALS__.invoke = (async (command: string, args: unknown, options?: { headers: Record<string, string> }) => {
    if (command !== 'request') return mocked(command, args as Record<string, unknown>, options);
    const headers = options?.headers ?? {};
    const method = headers['x-method'] ?? 'GET';
    const response = await fetch(`/api${headers['x-path']}`, {
      method,
      headers: { ...(headers['x-kind'] && { 'content-type': headers['x-kind'] }), ...(headers['x-key'] && { 'idempotency-key': headers['x-key'] }) },
      ...(method === 'GET' ? {} : { body: args as Uint8Array<ArrayBuffer> }),
    });
    const head = new TextEncoder().encode(JSON.stringify({ status: response.status, headers: [...response.headers] }));
    const body = new Uint8Array(await response.arrayBuffer());
    const answer = new Uint8Array(4 + head.length + body.length);
    new DataView(answer.buffer).setUint32(0, head.length, true);
    answer.set(head, 4);
    answer.set(body, 4 + head.length);
    return answer.buffer;
  }) as typeof mocked;
  Object.assign(window, {
    tauri: {
      calls,
      say: (event: string, payload: unknown) => {
        if (event === 'call') call = payload;
        return emit(event, payload);
      },
    },
  });
}

/** Personal mailboxes that keep nothing: `?boite` starts with one, `?boite=3` with three; the password « refus » is refused. */
function mailbox(count: number) {
  let accounts: MailAccount[] = ['camille.laurent@exemple.fr', 'famille.laurent@exemple.org', 'association@exemple.net'].slice(0, count).map((address) => ({
    address,
    firstName: 'Camille',
    lastName: 'LAURENT',
    imap: `imap.${address.split('@')[1]!}`,
    smtp: `smtp.${address.split('@')[1]!}`,
    signature: 'Camille Laurent\n06 00 00 00 00',
    signReplies: false,
    card: null,
  }));
  const now = Math.round(Date.now() / 1000);
  const people = ['Hélène Martin', 'Bibliothèque du quartier', 'Paul Renaud', 'Club de randonnée', 'Agence des Lilas'];
  const subjects = ['Dimanche midi', 'Votre réservation est prête', 'Photos du week-end', 'Sortie de samedi : horaires', 'Attestation annuelle'];
  const row = (at: number): MailRow => ({
    uid: 100 - at,
    from: people[at % people.length]!,
    address: `contact${String(at)}@exemple.fr`,
    subject: subjects[at % subjects.length]!,
    date: now - at * 40_000,
    unread: at < 2,
  });
  return (command: string, args: Record<string, unknown>) => {
    switch (command) {
      case 'mail_accounts':
        return accounts;
      case 'mail_unread':
        return accounts.map(({ address }, at) => ({ address, unread: [2, 0, 5][at] ?? 0 }));
      case 'mail_test':
      case 'mail_add': {
        const asked = args.account as MailLogin;
        const tried: Tried = { imap: asked.password === 'refus' ? 'REFUSED' : null, smtp: ['refus', 'envoi'].includes(asked.password) ? 'REFUSED' : null };
        if (command === 'mail_test' || tried.imap || tried.smtp) return tried;
        accounts = [
          ...accounts.filter((known) => known.address !== asked.address),
          {
            address: asked.address,
            firstName: asked.firstName,
            lastName: asked.lastName,
            imap: asked.imap,
            smtp: asked.smtp,
            signature: '',
            signReplies: false,
            card: null,
          },
        ];
        return tried;
      }
      case 'mail_change': {
        const { password, ...change } = args.change as MailChange;
        if (password === 'refus') return { imap: 'REFUSED', smtp: 'REFUSED' } satisfies Tried;
        accounts = accounts.map((known) => (known.address === args.address ? { ...known, ...change } : known));
        return { imap: null, smtp: null } satisfies Tried;
      }
      case 'mail_remove':
        accounts = accounts.filter((known) => known.address !== args.address);
        return true;
      case 'mail_page':
        return { total: 42, rows: Array.from({ length: args.page === 1 ? 30 : 12 }, (_, at) => row(at + (Number(args.page) - 1) * 30)) } satisfies MailPage;
      case 'mail_message': {
        const { unread: _, ...head } = row(100 - Number(args.uid));
        const text = 'Bonjour Camille,\n\nTout est prêt pour dimanche. On se retrouve à 12 h 30, devant la gare.\n\nÀ bientôt,\n' + head.from;
        return {
          ...head,
          replyTo: head.address,
          to: String(args.address),
          text,
          pieces: [{ name: 'plan.pdf', size: 184_000 }],
          messageId: 'x@exemple.fr',
        } satisfies MailMessage;
      }
      case 'mail_piece':
        return { id: 0, downloads: true } satisfies Saved;
      default:
        return null;
    }
  };
}

declare global {
  interface Window {
    __TAURI_INTERNALS__: { invoke: (command: string, args?: Record<string, unknown>, options?: { headers: Record<string, string> }) => Promise<unknown> };
  }
}
