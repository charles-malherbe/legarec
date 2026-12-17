import { render, toPlainText } from '@react-email/render';
import type { EmailConfig } from '@legarec/contracts';
import { CREDITOR_EMAILS } from './creditor';
import { DEBTOR_EMAILS } from './debtor';
import { REMINDER_EMAILS } from './reminders';
import { STAFF_EMAILS } from './staff';

/** Every e-mail Legarec sends: the 25 of the kit `kits/emails-handlebars`, `staff-message` and the six additions outside it. */
export const EMAILS = { ...REMINDER_EMAILS, ...DEBTOR_EMAILS, ...CREDITOR_EMAILS, ...STAFF_EMAILS };
export type EmailName = keyof typeof EMAILS;
export const EMAIL_NAMES = Object.keys(EMAILS) as EmailName[];
export const isEmailName = (name: string): name is EmailName => Object.hasOwn(EMAILS, name);

export interface RenderedEmail {
  subject: string;
  html: string;
  /** The text part, for the clients that do not read HTML. */
  text: string;
}

/**
 * The comments React writes for itself (between two texts side by side, around a boundary of Suspense, where the html, the
 * head and the body begin): nothing a reader sees, nothing a client needs.
 */
const markers = (html: string) => html.replace(/<!--(?: |\/?\$|html|head|body)-->/gu, '');
/** The doctype of HTML5, as the kit writes it, in place of that of XHTML React Email gives. */
const doctype = (html: string) => html.replace(/^<!DOCTYPE[^>]*>/iu, '<!DOCTYPE html>');

/**
 * An e-mail rendered by React Email: its data read by its schema (an error if they do not fit), its subject on one line,
 * its HTML and its text part. `config` is the firm's, from its settings (`emailConfigOf`).
 */
export async function renderEmail(name: EmailName, data: unknown, config: EmailConfig): Promise<RenderedEmail> {
  const { subject, element } = EMAILS[name](data, config);
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  return { subject, html: doctype(markers(html)), text };
}

/** The text part of an HTML written elsewhere (a version of an e-mail published by the firm), read as React Email reads its own. */
export const plainTextOf = (html: string): string => toPlainText(html);
