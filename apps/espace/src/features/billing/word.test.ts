import { billingData, templateDetail } from '@legarec/contracts';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { api } from '../../app/api';
import { mockApi, openAs } from '../../testing';
import { WORD_MODELS, wordModel } from './word';

mockApi();
const KINDS = ['INVOICE', 'QUOTE', 'CREDIT_NOTE', 'CONTRACT'] as const;
/** The words of the page, one line for each paragraph. */
const read = async (kind: (typeof KINDS)[number], firm: Partial<ReturnType<typeof billingData.parse>['firm']> = {}) => {
  const data = await api(billingData, '/billing');
  const blob = await wordModel(kind, await api(templateDetail, `/templates/${WORD_MODELS[kind].template}`), { ...data.firm, ...firm });
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const xml = strFromU8(files['word/document.xml']!);
  expect(new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror')).toBeNull();
  return xml
    .split('</w:p>')
    .map((part) => [...part.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/gu)].map((match) => match[1]).join(''))
    .filter(Boolean)
    .join('\n')
    .replaceAll('&amp;', '&');
};

describe('Word templates of Facturation (24/12/2026)', () => {
  it('writes the four documents in the words in service, what is left to type between brackets', async () => {
    openAs('ad', '/facturation');
    for (const kind of KINDS) {
      const text = await read(kind);
      expect(text, kind).toContain(WORD_MODELS[kind].label);
      expect(text, kind).toContain('[Nom du client]');
      // No field of the templates left as code.
      expect(text, kind).not.toMatch(/\{\{|\}\}|undefined/u);
    }
    expect(await read('INVOICE')).toMatch(/Net à payer TTC[\s\S]*L441-10 du Code de commerce/u);
    expect(await read('QUOTE')).toMatch(/Objet : \[Objet\][\s\S]*Total TTC[\s\S]*Bon pour accord, pour le client/u);
    // The columns of the PDF (26/12/2026).
    for (const kind of ['INVOICE', 'QUOTE', 'CREDIT_NOTE'] as const) expect(await read(kind), kind).toMatch(/Désignation\nQté\nPU HT\nTVA\nTotal HT/u);
    expect(await read('CREDIT_NOTE')).toMatch(/Cet avoir corrige la facture n° \[Numéro et date de la facture corrigée\][\s\S]*Total de l’avoir TTC/u);
    expect(await read('CONTRACT')).toMatch(/Article 1 – [\s\S]*Article 2 – [\s\S]*Pour le créancier/u);
  });

  it('prints the identity of the firm once it is filled in, and asks for what is not', async () => {
    openAs('ad', '/facturation');
    const known = await read('INVOICE', {
      address: '10 rue de la Paix, 75002 Paris',
      siren: '732829007',
      vat: 'FR44732829007',
      rcs: 'RCS Paris',
      lateRate: '12 %',
    });
    expect(known).toContain('10 rue de la Paix, 75002 Paris');
    expect(known).toContain('SIREN 732 829 007');
    expect(known).toContain('administratif@legarec.fr');
    expect(known).toContain('Pénalités de retard : 12 %.');
    expect(await read('INVOICE')).toContain('[Taux des pénalités de retard]');
  });
});
