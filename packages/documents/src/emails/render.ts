import { render, toPlainText } from '@react-email/render';
import type { EmailConfig, StaffMessageData } from '@legarec/contracts';
import { createElement } from 'react';
import { ADDITION_EMAILS } from './additions';
import { renderToEmail } from './firm/render';
import { KIT_EMAILS } from './kit';
import { REMINDER_EMAILS } from './reminders';
import { Signature } from './Signature';
// The firm's HTML attributes of the mail clients (`bgcolor`, `border`, `msoHide`), for whoever compiles these sources.
import type {} from './firm/react-email-attributes';

/**
 * Every e-mail Legarec knows: the 22 of the application and the 4 reminders as the firm wrote them in React Email
 * (17/12/2026, `firm/`), `staff-message` and the six additions on the firm's layout. `reminder-0` is a template only: no
 * rule sends it yet (question 466).
 */
export const EMAILS = { ...REMINDER_EMAILS, ...KIT_EMAILS, ...ADDITION_EMAILS };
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
 * head and the body begin): nothing a reader sees, nothing a client needs. The conditional comment of Outlook stays.
 */
const markers = (html: string) => html.replace(/<!--(?: |\/?\$|html|head|body)-->/gu, '');
/** The doctype of HTML5, as the kit wrote it and as the previews of the espace expect it, in place of that of XHTML React Email gives. */
const doctype = (html: string) => html.replace(/^<!DOCTYPE[^>]*>/iu, '<!DOCTYPE html>');

/**
 * An e-mail: its data read by its schema (an error if they do not fit), its subject on one line, its HTML and its text part
 * by the firm's `renderToEmail` (which adds the style of Outlook for Windows to the head). `config` is the firm's, from its
 * settings (`emailConfigOf`).
 */
export async function renderEmail(name: EmailName, data: unknown, config: EmailConfig): Promise<RenderedEmail> {
  const { subject, element } = EMAILS[name](data, config);
  const { html, text } = await renderToEmail(element);
  return { subject, html: doctype(markers(html)), text };
}

/** The signature of a colleague alone (a table, no document around it), as their messages carry it: what « Mon compte » shows. */
export const renderSignature = async (sender: StaffMessageData['sender'], config: EmailConfig): Promise<string> =>
  markers(await render(createElement(Signature, { sender, config }))).replace(/^<!DOCTYPE[^>]*>/iu, '');

/** The text part of an HTML written elsewhere (a version of an e-mail published by the firm), read as React Email reads its own. */
export const plainTextOf = (html: string): string => toPlainText(html);
