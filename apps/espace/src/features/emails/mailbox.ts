import type { EmailThread, mailboxData } from '@legarec/contracts';
import type { IconName, Tone } from '@legarec/ui';
import type { z } from 'zod';

export type Mailbox = z.infer<typeof mailboxData>;
export type Sender = Mailbox['sender'];
export type AutomaticEmail = Mailbox['automatic'][number];
export type Category = EmailThread['category'];

/** The colour of each category, in the list, the labels and the linked case. */
export const TONE: Record<Category, Tone> = {
  PAYMENT_PLAN: 'warning',
  DISPUTE: 'violet',
  PAYMENT: 'success',
  PROMISE: 'warning',
  BOUNCE: 'danger',
  OTHER: 'neutral',
};
/** « À traiter »: a payment plan asked, a dispute or a bounce. */
const TODO: Category[] = ['PAYMENT_PLAN', 'DISPUTE', 'BOUNCE'];

export type Filter = 'all' | 'unread' | 'todo' | 'portal';
/** The tabs of the toolbar, in their validated order, with their word in the address (`?onglet=`). */
export const FILTERS: readonly { id: Filter; label: string; slug: string; test: (item: EmailThread) => boolean }[] = [
  { id: 'all', label: 'Tous', slug: 'tous', test: () => true },
  { id: 'unread', label: 'Non lus', slug: 'non-lus', test: (item) => item.unread },
  { id: 'todo', label: 'À traiter', slug: 'a-traiter', test: (item) => TODO.includes(item.category) },
  { id: 'portal', label: 'Espace paiement', slug: 'espace-debiteur', test: (item) => item.source === 'DEBTOR_PORTAL' },
];
export const FILTER_SLUGS = Object.fromEntries(FILTERS.map((item) => [item.id, item.slug])) as Record<Filter, string>;

export type Folder = 'inbox' | 'sent' | 'drafts' | 'auto' | 'archive';
/** The folders of the mailbox, in their validated order, with their word in the address (`?boite=`). */
export const FOLDERS: readonly { id: Folder; label: string; slug: string }[] = [
  { id: 'inbox', label: 'Boîte de réception', slug: 'reception' },
  { id: 'sent', label: 'Envoyés', slug: 'envoyes' },
  { id: 'drafts', label: 'Brouillons', slug: 'brouillons' },
  { id: 'auto', label: 'Relances auto.', slug: 'relances-auto' },
  { id: 'archive', label: 'Archivés', slug: 'archives' },
];
export const FOLDER_SLUGS = Object.fromEntries(FOLDERS.map((item) => [item.id, item.slug])) as Record<Folder, string>;
/** Their icons, in the column of the desktop application. */
export const FOLDER_ICONS: Record<Folder, IconName> = { inbox: 'inbox', sent: 'send', drafts: 'edit', auto: 'route', archive: 'archive' };
/** The folders that list conversations, with their labels and the reading pane; the others list their own rows. */
export const isThreadFolder = (folder: Folder) => folder === 'inbox' || folder === 'sent' || folder === 'archive';

/** What became of an automatic e-mail: delivered only once Resend says so (neither opening nor clicks are followed). */
export const AUTO_STATUS: Record<AutomaticEmail['status'], readonly [string, Tone]> = {
  PENDING: ['En attente', 'neutral'],
  SENT: ['Envoyé', 'info'],
  DELIVERED: ['Distribué', 'success'],
  UNCERTAIN: ['Incertain', 'warning'],
  FAILED: ['Rejeté', 'danger'],
};

/** After this long without a draft, the screen stops reading again: the worker may be stopped. */
export const DRAFT_WAIT_MS = 90_000;
/** How long « Actualiser » waits for the worker, then for the other mailboxes once this one is read (23/12/2026). */
export const SYNC_WAIT_MS = 45_000;
export const SYNC_LAST_MS = 2_000;
/** Beyond this, the last reading of the mailbox is said late. */
export const SYNC_LATE_MINUTES = 15;
/** The answers left this hour from the mailbox, at or below which the screen warns, as the new message does. */
export const QUOTA_WARNING = 20;
/** The longest answer the space of the debtor takes (`portalMessageBody`). */
export const PORTAL_TEXT = 5000;

/** The draft is there, or the assistant will not write one (refused by a guard, budget spent): nothing more to wait for. */
export const settled = (item: EmailThread | undefined) => !item?.ai || item.ai.draft !== null || item.ai.draftable === false;

/** An answer being written, kept while another message is read (26/12/2026): in memory only, as long as the page is open. */
export interface KeptReply {
  text: string;
  drafted: boolean;
}
export function replyKeeper() {
  const kept = new Map<string, KeptReply>();
  return {
    of: (id: string) => kept.get(id),
    keep: (id: string, reply: KeptReply) => void (reply.text.trim() ? kept.set(id, reply) : kept.delete(id)),
  };
}
export type ReplyKeeper = ReturnType<typeof replyKeeper>;

/** The conversations of a folder; the drafts and the automatic e-mails are not conversations. */
export function threadsOf(threads: EmailThread[], folder: Folder): EmailThread[] {
  if (folder === 'archive') return threads.filter((item) => item.archived);
  if (folder === 'inbox') return threads.filter((item) => !item.archived);
  if (folder === 'sent') return threads.filter((item) => item.replies.length > 0);
  return [];
}
