/**
 * The preview loads nothing from outside, whatever the file contains, but the typeface of the e-mails: the logo
 * and the fonts of a letter are inside its page.
 */
const PREVIEW_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data: https://media.legarec.fr">`;
/**
 * The page rendered by the API, as the frame shows it: its policy first, then the marks of « Repérer les champs » in the
 * colours of the theme (the frame reads none of the espace's styles).
 */
export const framed = (html: string) => {
  const root = getComputedStyle(document.documentElement);
  const token = (name: string) => root.getPropertyValue(name).trim();
  const marks = `<style>mark.champ{background:${token('--bleu-pale')};color:inherit;border-bottom:1px solid ${token('--bleu-200')};border-radius:${token('--r-xs')}}</style>`;
  const head = `${PREVIEW_POLICY}${marks}`;
  // After the doctype, never before it: the page keeps its standards mode.
  if (/<head[^>]*>/iu.test(html)) return html.replace(/<head[^>]*>/iu, (tag) => `${tag}${head}`);
  if (/<html[^>]*>/iu.test(html)) return html.replace(/<html[^>]*>/iu, (tag) => `${tag}<head>${head}</head>`);
  return `${head}${html}`;
};

/**
 * The e-mail in a frame with neither script nor origin of its own (`sandbox=""`), and its own policy first: its images and
 * its typeface from the media of the firm only, nothing else fetched; its links open nothing. The doctype stays first.
 */
const EMAIL_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https://media.legarec.fr; font-src https://media.legarec.fr"><base target="_blank">`;
export const framedEmail = (html: string) =>
  /<head[^>]*>/iu.test(html) ? html.replace(/<head[^>]*>/iu, (head) => `${head}${EMAIL_POLICY}`) : `${EMAIL_POLICY}${html}`;
/** The signature of a colleague, a table on its own: the page around it is written here. */
export const framedSignature = (table: string) =>
  framedEmail(`<!DOCTYPE html><html lang="fr"><head><style>body{margin:8px}</style></head><body>${table}</body></html>`);
