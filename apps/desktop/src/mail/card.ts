import { sirenGroups, firmSignatureHtml, firmSignatureText, formatPhone, phoneE164, type FirmSignatory } from '@legarec/contracts';
import type { MailAccount, MailCard } from '../native/bridge';

/** The colours of Legarec, until others are chosen. */
export const NEW_CARD: MailCard = { role: '', phone: '', extension: '', postal: '', siren: '', main: '#002B74', accent: '#FCBE03' };

export interface Signatory {
  firstName: string;
  lastName: string;
  address: string;
}
const nameOf = ({ firstName, lastName }: Signatory) => `${firstName} ${lastName}`.trim();
const escaped = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

/** Of the firm: the one signature of `firmSignatureHtml`. The others choose two colours. No picture in either (requests of the user, 26/12/2026). */
export const isOfFirm = (address: string) => /@legarec\.fr$/iu.test(address.trim());

const sirenLine = ({ siren }: MailCard) => siren && `SIREN ${sirenGroups(siren)}`;
const phoneLine = ({ phone, extension }: MailCard) =>
  [phone.trim() && `Tél. ${formatPhone(phone.trim())}`, extension && (phone.trim() ? `poste ${extension}` : `Poste ${extension}`)].filter(Boolean).join(', ');

const signatory = (who: Signatory, card: MailCard): FirmSignatory => ({
  name: nameOf(who),
  jobTitle: card.role.trim(),
  phone: card.phone.trim() && formatPhone(card.phone.trim()),
  phoneHref: phoneE164(card.phone) ?? undefined,
  extension: card.extension,
  email: who.address,
  address: card.postal.trim(),
});

/** The words of the signature: what the message carries for who reads without colours, and what the person may rewrite. */
export const cardText = (who: Signatory, card: MailCard) =>
  isOfFirm(who.address)
    ? firmSignatureText(signatory(who, card))
    : [nameOf(who), card.role.trim(), phoneLine(card), who.address, card.postal.trim(), sirenLine(card)].filter(Boolean).join('\n');

/**
 * The signature as the correspondents see it: tables and styles on each element, the only ones that Outlook, Gmail and the others
 * draw alike. The preview and the message come from here both.
 */
export function cardHtml(who: Signatory, card: MailCard): string {
  if (isOfFirm(who.address)) return firmSignatureHtml(signatory(who, card));
  const link = (href: string, text: string) => `<a href="${escaped(href)}" style="color:${card.main};text-decoration:none">${escaped(text)}</a>`;
  const line = (content: string, style = '') => `<div style="${style}">${content}</div>`;
  const phone = phoneE164(card.phone);
  const number = escaped(formatPhone(card.phone.trim()));
  const calls = escaped(phoneLine(card));
  const lines = [
    nameOf(who) && line(escaped(nameOf(who)), `font-size:16px;font-weight:bold;color:${card.main}`),
    card.role.trim() && line(escaped(card.role.trim()), 'color:#555555'),
    calls && line(phone ? calls.replace(number, () => link(`tel:${phone}`, formatPhone(card.phone.trim()))) : calls),
    line(link(`mailto:${who.address}`, who.address)),
    card.postal.trim() && line(escaped(card.postal.trim())),
    card.siren && line(escaped(sirenLine(card))),
  ].filter(Boolean);
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#333333"><tr>' +
    `<td style="padding:2px 0 2px 16px;border-left:3px solid ${card.accent};vertical-align:middle">${lines.join('')}</td></tr></table>`
  );
}

/** The whole message drawn, its signature in place of its words; null when there is none, or when it was rewritten. */
export function messageHtml(text: string, account: MailAccount): string | null {
  const at = account.card && account.signature ? text.indexOf(account.signature) : -1;
  if (at < 0) return null;
  const words = (part: string) => escaped(part).replace(/\n/gu, '<br>');
  const card = cardHtml(account, account.card!);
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
