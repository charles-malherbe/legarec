import { formatPhone, phoneE164 } from '@legarec/contracts';
import type { MailAccount, MailCard } from '../native/bridge';

/** The colours of Legarec, until others are chosen. */
export const NEW_CARD: MailCard = { role: '', phone: '', extension: '', postal: '', site: '', main: '#002B74', accent: '#FCBE03' };
/** `LOGO` of send.rs: the picture travels inside the message. */
export const SENT_LOGO = 'cid:logo@legarec';

export interface Signatory {
  firstName: string;
  lastName: string;
  address: string;
}
const nameOf = ({ firstName, lastName }: Signatory) => `${firstName} ${lastName}`.trim();
const escaped = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

/** Of the firm: its emblem and its site. The others say where they are, from their SIREN (requests of the user, 26/12/2026). */
export const isOfFirm = (address: string) => /@legarec\.fr$/iu.test(address.trim());

/** « www.exemple.fr » as a person types it → its address; null when it is not one. Never anything but a page of the web. */
export function siteUrl(site: string): string | null {
  const typed = site.trim();
  if (!typed) return null;
  try {
    const url = new URL(/^https?:\/\//iu.test(typed) ? typed : `https://${typed}`);
    return /^[^.\s]+(\.[^.\s]+)+$/u.test(url.hostname) && !url.username ? url.href : null;
  } catch {
    return null;
  }
}
const shownSite = (site: string) =>
  site
    .trim()
    .replace(/^https?:\/\//iu, '')
    .replace(/\/$/u, '');
const phoneLine = ({ phone, extension }: MailCard) =>
  [phone.trim() && `Tél. ${formatPhone(phone.trim())}`, extension && (phone.trim() ? `poste ${extension}` : `Poste ${extension}`)].filter(Boolean).join(', ');

/** The words of the signature: what the message carries for who reads without colours, and what the person may rewrite. */
export const cardText = (who: Signatory, card: MailCard) =>
  [nameOf(who), card.role.trim(), phoneLine(card), who.address, card.postal.trim(), shownSite(card.site)].filter(Boolean).join('\n');

/** The size of a PNG, read in its first bytes. */
function sizeOf(png: string): { width: number; height: number } {
  const head = atob(png.slice(png.indexOf(',') + 1, png.indexOf(',') + 33));
  const at = (start: number) => [0, 1, 2, 3].reduce((sum, next) => sum * 256 + (head.charCodeAt(start + next) || 0), 0);
  return { width: at(16), height: at(20) };
}

/**
 * The signature as the correspondents see it: tables and styles on each element, the only ones that Outlook, Gmail and the others
 * draw alike. The preview and the message come from here both.
 */
export function cardHtml(who: Signatory, card: MailCard, logo: string | null, source = logo): string {
  const link = (href: string, text: string) => `<a href="${escaped(href)}" style="color:${card.main};text-decoration:none">${escaped(text)}</a>`;
  const line = (content: string, style = '') => `<div style="${style}">${content}</div>`;
  const phone = phoneE164(card.phone);
  const number = escaped(formatPhone(card.phone.trim()));
  const calls = escaped(phoneLine(card));
  const site = siteUrl(card.site);
  const lines = [
    nameOf(who) && line(escaped(nameOf(who)), `font-size:16px;font-weight:bold;color:${card.main}`),
    card.role.trim() && line(escaped(card.role.trim()), 'color:#555555'),
    calls && line(phone ? calls.replace(number, () => link(`tel:${phone}`, formatPhone(card.phone.trim()))) : calls),
    line(link(`mailto:${who.address}`, who.address)),
    card.postal.trim() && line(escaped(card.postal.trim())),
    site && line(link(site, shownSite(card.site))),
  ].filter(Boolean);
  // Drawn twice as large as it shows, for the finest screens.
  const { width, height } = logo ? sizeOf(logo) : { width: 0, height: 0 };
  const [wide, high] = [Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2))];
  const picture = logo
    ? `<td style="padding:0 16px 0 0;vertical-align:middle"><img src="${source!}" width="${String(wide)}" height="${String(high)}" alt="Logo" style="display:block;border:0"></td>`
    : '';
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#333333"><tr>' +
    `${picture}<td style="padding:2px 0 2px 16px;border-left:3px solid ${card.accent};vertical-align:middle">${lines.join('')}</td></tr></table>`
  );
}

/** The whole message drawn, its signature in place of its words; null when there is none, or when it was rewritten. */
export function messageHtml(text: string, account: MailAccount): string | null {
  const at = account.card && account.signature ? text.indexOf(account.signature) : -1;
  if (at < 0) return null;
  const words = (part: string) => escaped(part).replace(/\n/gu, '<br>');
  const card = cardHtml(account, account.card!, account.logo, SENT_LOGO);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:21px;color:#222222">${words(text.slice(0, at))}${card}${words(text.slice(at + account.signature.length))}</body></html>`;
}

/** How well a colour reads on white (WCAG): 4.5 at least for a text. */
export function readsOnWhite(colour: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const part = parseInt(colour.slice(start, start + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05) >= 4.5;
}

/** Twice what the signature shows at most: 160 × 80. */
const LARGEST = { width: 320, height: 160 };
/** Drawn again: small enough for every message, a PNG whatever it was, and without what a photograph says of its author. */
export async function drawnLogo(file: File): Promise<string> {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, LARGEST.width / picture.width, LARGEST.height / picture.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL('image/png');
}
