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

const NOTICE = 'Ce message est confidentiel. S’il ne vous est pas destiné, merci de le signaler à l’expéditeur et de le supprimer.';
const FONT = 'font-family:Arial,Helvetica,sans-serif';
const NAVY = '#002B74';
const MUTED = '#5D7087';
const GOLD = '#FCBE03';

const escaped = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
const phoneText = ({ phone, extension }: FirmSignatory) => `${phone ?? ''}${extension ? `, poste ${extension}` : ''}`;

const exactly = (size: number, line: number) => `${FONT};font-size:${String(size)}px;line-height:${String(line)}px;mso-line-height-rule:exactly`;
const table = (rows: string, more = '') =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${more} style="border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt"><tbody>${rows}</tbody></table>`;

export interface SignatureLines {
  /** Each already escaped: a link may be in it. An empty one leaves no line. */
  name: string;
  jobTitle?: string | undefined;
  contact: (string | undefined)[];
  colours: { name: string; jobTitle: string; text: string };
}
/**
 * The lines of every signature, of the firm or not (27/12/2026, request of the user: « Améliorer interligne signature mail »):
 * the name and the job close together, some air, then the contact details, 18 px each. The same height in Outlook as elsewhere.
 */
export function signatureLines({ name, jobTitle, contact, colours }: SignatureLines): string {
  const row = (content: string, style: string, above = 0) =>
    `<tr><td style="padding:${String(above)}px 0 0 0;vertical-align:top;${style}">${content}</td></tr>`;
  const identity = [
    name && row(name, `${exactly(16, 20)};font-weight:bold;color:${colours.name}`),
    jobTitle && row(jobTitle, `${exactly(13, 18)};color:${colours.jobTitle}`),
  ].filter(Boolean);
  const details = contact
    .filter(Boolean)
    .map((line, index) => row(line!, `${exactly(13, 18)};color:${colours.text}`, index === 0 && identity.length > 0 ? 8 : 0));
  return table([...identity, ...details].join(''));
}

/** The same in words, for who reads without colours. */
export const firmSignatureText = (who: FirmSignatory) =>
  `${[who.name, who.jobTitle, who.phone && `Tél. ${phoneText(who)}`, who.email, who.address].filter(Boolean).join('\n')}\n\n${NOTICE}`;

/**
 * The signature of the firm, drawn in one place (requests of the user, 26/12/2026: « 1 et 3 doivent être pareil », « Pas de logo
 * tout court pour signature mail »): the e-mails of the espace, « Mon compte › Profil » and the desktop application show this very
 * drawing. A gold line, then who writes; no picture, no site. The number dials the extension after a pause. Tables, `bgcolor` and
 * styles on each element: what Outlook, Gmail and the others draw alike. Without its links where it is only shown, under a
 * message being written.
 */
export function firmSignatureHtml(who: FirmSignatory, links = true): string {
  const link = (href: string, text: string) => {
    const style = `style="color:${NAVY};text-decoration:none"`;
    return links ? `<a href="${escaped(href)}" ${style}>${escaped(text)}</a>` : `<span ${style}>${escaped(text)}</span>`;
  };
  const calls = who.phoneHref ? link(`tel:${who.phoneHref}${who.extension ? `,${who.extension}` : ''}`, phoneText(who)) : escaped(phoneText(who));
  const lines = signatureLines({
    name: escaped(who.name),
    jobTitle: who.jobTitle && escaped(who.jobTitle),
    contact: [who.phone && `Tél. ${calls}`, link(`mailto:${who.email}`, who.email), who.address && escaped(who.address)],
    colours: { name: NAVY, jobTitle: MUTED, text: '#16233B' },
  });
  const body =
    `<tr><td width="3" bgcolor="${GOLD}" style="width:3px;background-color:${GOLD};font-size:1px;line-height:1px;mso-line-height-rule:exactly">&nbsp;</td>` +
    `<td style="padding:0 0 0 14px;vertical-align:middle">${lines}</td></tr>` +
    `<tr><td colspan="2" style="padding:12px 0 0 0;${exactly(11, 15)};color:${MUTED}">${NOTICE}</td></tr>`;
  return table(`<tr><td bgcolor="#FFFFFF" style="padding:14px 10px;background-color:#FFFFFF">${table(body)}</td></tr>`, ' bgcolor="#FFFFFF"');
}
