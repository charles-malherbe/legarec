import { vatText, type SettingsSection } from '@legarec/contracts';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

/**
 * The Word files of the firm (its archive of 29/12/2026), one per document, kept without its bank account, address, numbers or
 * signature: those are fields in double braces, filled from Paramètres › Cabinet when a colleague takes the file. Each file is a
 * chunk of its own, inside the script: the content policy of the espace lets a page read nothing but the API.
 */
const FILES = import.meta.glob<string>('./word/*.docx', { query: '?url&inline', import: 'default' });

/** What the files name of the firm, and what is left to type while Paramètres › Cabinet does not know it. */
const FIELDS = {
  address: 'adresse du cabinet',
  phone: 'téléphone',
  email: 'e-mail du recouvrement',
  billingEmail: 'e-mail administratif',
  legalForm: 'forme juridique et capital',
  rcs: 'RCS',
  vat: 'n° de TVA',
  iban: 'IBAN',
  bic: 'BIC',
  holder: 'titulaire du compte',
  bankName: 'banque',
  chequePayee: 'ordre des chèques',
  chequeAddress: 'adresse d’envoi des chèques',
} as const;
export type WordFirm = Record<keyof typeof FIELDS, string>;

export function firmOf(section: Pick<SettingsSection, 'blocks'>): WordFirm {
  const known = section.blocks.flatMap((block) => block.fields);
  return Object.fromEntries(
    Object.entries(FIELDS).map(([id, label]) => {
      const value = String(known.find((field) => field.id === id)?.value ?? '').trim();
      if (!value || value.startsWith('[')) return [id, `[${label}]`];
      return [id, id === 'vat' ? vatText(value) : value];
    }),
  ) as WordFirm;
}

const escaped = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
export const wordNames = () => Object.keys(FILES).map((path) => path.slice('./word/'.length, -'.docx'.length));

/** The Word file of a document, with the identity of the firm. */
export async function wordFile(id: string, firm: WordFirm): Promise<Uint8Array<ArrayBuffer>> {
  const load = FILES[`./word/${id}.docx`];
  if (!load) throw new Error('Unknown Word file');
  const inline = await load();
  const bytes = Uint8Array.from(atob(inline.slice(inline.indexOf(',') + 1)), (char) => char.charCodeAt(0));
  const parts = unzipSync(bytes);
  for (const [name, content] of Object.entries(parts))
    if (/^word\/(?:document|header\d*|footer\d*)\.xml$/u.test(name))
      parts[name] = strToU8(strFromU8(content).replace(/\{\{(\w+)\}\}/gu, (_, field: string) => escaped(firm[field as keyof WordFirm] ?? `[${field}]`)));
  return new Uint8Array(zipSync(parts));
}
export const WORD_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
