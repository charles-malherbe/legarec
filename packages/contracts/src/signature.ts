/** Who signs a message of the firm. The phone as it is read (« 01 87 88 02 98 ») and as it is dialled (« +33187880298 »). */
export interface FirmSignatory {
  name: string;
  jobTitle?: string | undefined;
  phone?: string | undefined;
  phoneHref?: string | undefined;
  extension?: string | undefined;
  email: string;
  address?: string | undefined;
}

const SITE = 'https://www.legarec.fr';
/** The emblem of the media kit, for a message that loads its pictures; the desktop application puts it inside its own. */
const EMBLEM = 'https://media.legarec.fr/marque/legarec-embleme-couleur.png';
const NOTICE = 'Ce message est confidentiel. S’il ne vous est pas destiné, merci de le signaler à l’expéditeur et de le supprimer.';
const FONT = 'font-family:Arial,Helvetica,sans-serif';
const NAVY = '#002B74';
const MUTED = '#5D7087';
const GOLD = '#FCBE03';

const escaped = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
const phoneText = ({ phone, extension }: FirmSignatory) => `${phone ?? ''}${extension ? `, poste ${extension}` : ''}`;

/** The same in words, for who reads without pictures or colours. The site is only behind the emblem. */
export const firmSignatureText = (who: FirmSignatory) =>
  `${[who.name, who.jobTitle, who.phone && `Tél. ${phoneText(who)}`, who.email, who.address].filter(Boolean).join('\n')}\n\n${NOTICE}`;

/**
 * The signature of the firm, drawn in one place (requests of the user, 26/12/2026: « 1 et 3 doivent être pareil », « Lien url
 * legarec sur logo et pas en clair »): the e-mails of the espace, « Mon compte › Profil » and the desktop application show this
 * very drawing. The emblem opens the site; then a gold line, and who writes. The number dials the extension after a pause.
 * Tables, `bgcolor` and styles on each element: what Outlook, Gmail and the others draw alike.
 */
export function firmSignatureHtml(who: FirmSignatory, emblem: string = EMBLEM): string {
  const exactly = (size: number, line: number) => `${FONT};font-size:${String(size)}px;line-height:${String(line)}px;mso-line-height-rule:exactly`;
  const table = (rows: string, more = '') =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${more} style="border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt"><tbody>${rows}</tbody></table>`;
  const row = (content: string, style = `${exactly(13, 20)};color:#16233B`) => `<tr><td style="padding:0;vertical-align:top;${style}">${content}</td></tr>`;
  const link = (href: string, text: string) => `<a href="${escaped(href)}" style="color:${NAVY};text-decoration:none">${escaped(text)}</a>`;
  const calls = who.phoneHref ? link(`tel:${who.phoneHref}${who.extension ? `,${who.extension}` : ''}`, phoneText(who)) : escaped(phoneText(who));
  const lines = [
    row(escaped(who.name), `${exactly(16, 22)};font-weight:bold;color:${NAVY}`),
    who.jobTitle ? row(escaped(who.jobTitle), `${exactly(13, 20)};color:${MUTED}`) : '',
    who.phone ? row(`Tél. ${calls}`) : '',
    row(link(`mailto:${who.email}`, who.email)),
    who.address ? row(escaped(who.address)) : '',
  ].join('');
  const image = `<img src="${escaped(emblem)}" alt="Legarec" width="72" height="79" style="display:block;border:0;outline:none;text-decoration:none;width:72px;height:79px;${FONT};font-size:13px;font-weight:bold;color:${NAVY}">`;
  const body =
    `<tr><td width="72" style="width:72px;padding:0 14px 0 0;vertical-align:middle"><a href="${SITE}" style="color:${NAVY};text-decoration:none">${image}</a></td>` +
    `<td width="3" bgcolor="${GOLD}" style="width:3px;background-color:${GOLD};font-size:1px;line-height:1px;mso-line-height-rule:exactly">&nbsp;</td>` +
    `<td style="padding:0 0 0 14px;vertical-align:middle">${table(lines)}</td></tr>` +
    `<tr><td colspan="3" style="padding:12px 0 0 0;${exactly(11, 15)};color:${MUTED}">${NOTICE}</td></tr>`;
  return table(`<tr><td bgcolor="#FFFFFF" style="padding:14px 10px;background-color:#FFFFFF">${table(body)}</td></tr>`, ' bgcolor="#FFFFFF"');
}
