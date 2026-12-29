import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { WORD_MODELS } from './TemplateKit';
import { firmOf, wordFile, wordNames, type WordFirm } from './word';

const field = (id: string, value: string) => ({ id, label: id, kind: 'text', value }) as never;
const firm = (values: Record<string, string>): WordFirm =>
  firmOf({ blocks: [{ id: 'b', title: 'b', fields: Object.entries(values).map(([id, value]) => field(id, value)) }] } as never);
const KNOWN = { address: '1 rue du Test, 75001 Paris', phone: '01 02 03 04 05', holder: 'Martin & Fils <SARL>', iban: 'FR76 TEST', bic: '[BIC]' };
const textOf = (file: Uint8Array) =>
  Object.entries(unzipSync(file))
    .filter(([name]) => name.endsWith('.xml'))
    .map(([, content]) => strFromU8(content))
    .join('\n');
const ids = WORD_MODELS.flatMap(({ items }) => items.map(({ id }) => id));

describe('Word files of the firm', () => {
  it('offers every file once', () => {
    expect([...ids].sort()).toEqual(wordNames().sort());
  });

  it.each(ids)('%s: opens, says nothing of the firm by itself, and holds no field left', async (id) => {
    const bare = textOf(await wordFile(id, firm({})));
    expect(bare).toContain('<w:body>');
    expect(bare).not.toMatch(/\{\{|\bMonge\b|FR ?\d{2} ?\d{3}|RCS Paris|01.87.88/u);
    // Payment by cheque or transfer only.
    expect(bare).not.toMatch(/carte bancaire|prélèvement/iu);
    // Nothing that runs or that calls another address.
    expect(Object.keys(unzipSync(await wordFile(id, firm({})))).join()).not.toMatch(/vba|embeddings|activeX/iu);
    expect(bare).not.toContain('TargetMode="External"');
  });

  it('prints the values of Paramètres › Cabinet, escaped, and leaves an unknown one between brackets', async () => {
    const text = textOf(await wordFile('rib', firm(KNOWN)));
    expect(text).toContain('Martin &amp; Fils &lt;SARL&gt;');
    expect(text).toContain('FR76 TEST');
    expect(text).toContain('[BIC]');
    expect(text).toContain('[banque]');
    expect(
      new DOMParser().parseFromString(strFromU8(unzipSync(await wordFile('rib', firm(KNOWN)))['word/document.xml']!), 'text/xml').querySelector('parsererror'),
    ).toBeNull();
  });
});
