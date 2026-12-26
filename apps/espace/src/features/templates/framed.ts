/** The preview loads nothing from outside, whatever the file contains: the logo and the fonts of a letter are inside its page. */
const PREVIEW_POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`;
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
