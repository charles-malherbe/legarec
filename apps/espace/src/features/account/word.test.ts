import { settingsSection, templateDetail, templatesData, type TemplateSummary } from '@legarec/contracts';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { api } from '../../app/api';
import { mockApi, openAs } from '../../testing';
import { firmOf, wordModel, type WordFirm } from './word';

mockApi();
const summary = async (id: string): Promise<TemplateSummary> => (await api(templatesData, '/templates')).items.find((item) => item.id === id)!;
/** The words of the file, one line for each paragraph. */
const read = async (id: string, firm: Partial<WordFirm> = {}) => {
  const cabinet = firmOf(await api(settingsSection, '/settings/firm/cabinet'));
  const blob = await wordModel(await summary(id), await api(templateDetail, `/templates/${id}`), { ...cabinet, ...firm });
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
const BILLING = { 'fac-com': 'Facture', 'dev-amiable': 'Devis', avoir: 'Avoir', 'con-convention': 'Contrat' };
const LETTERS = ['amiable', 'ferme', 'demeure', 'echeancier', 'attestation'];

describe('Word files of the template kit (29/12/2026)', () => {
  it('writes the documents of Facturation in the words in service, what is left to type between brackets', async () => {
    openAs('ad', '/compte');
    for (const [id, label] of Object.entries(BILLING)) {
      const text = await read(id);
      expect(text, id).toContain(label);
      expect(text, id).toContain('[Nom du client]');
      // No field of the templates left as code.
      expect(text, id).not.toMatch(/\{\{|\}\}|undefined/u);
    }
    expect(await read('fac-com')).toMatch(/Net à payer TTC[\s\S]*L441-10 du Code de commerce/u);
    expect(await read('dev-amiable')).toMatch(/Objet : \[Objet\][\s\S]*Total TTC[\s\S]*Bon pour accord, pour le client/u);
    for (const id of ['fac-com', 'dev-amiable', 'avoir']) expect(await read(id), id).toMatch(/Désignation\nQté\nPU HT\nTVA\nTotal HT/u);
    expect(await read('avoir')).toMatch(/Cet avoir corrige la facture n° \[Numéro et date de la facture corrigée\][\s\S]*Total de l’avoir TTC/u);
    expect(await read('con-convention')).toMatch(/Article 1 – [\s\S]*Article 2 – [\s\S]*Pour le créancier/u);
  });

  it('prints the identity of the firm once it is filled in, and asks for what is not', async () => {
    openAs('ad', '/compte');
    const known = await read('fac-com', {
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
    expect(await read('fac-com')).toContain('[Taux des pénalités de retard]');
  });

  it('writes the letters with the mentions their PDF carries, and never an access code', async () => {
    openAs('cl', '/compte');
    for (const id of LETTERS) {
      const text = await read(id);
      expect(text, id).toMatch(/Pour le compte de \[Créancier\][\s\S]*\[Nom du destinataire\][\s\S]*Objet : /u);
      expect(text, id).toMatch(/Pour le cabinet .+,\nService recouvrement/u);
      expect(text, id).not.toMatch(/\{\{|\}\}|undefined|code de paiement/u);
    }
    // Article R. 124-4 and the quote of L. 111-8, on every letter that asks for a payment.
    for (const id of ['amiable', 'ferme', 'demeure'])
      expect(await read(id), id).toMatch(
        /Détail de la créance[\s\S]*Principal\n[\s\S]*Intérêts\n[\s\S]*Indemnités forfaitaires et accessoires[\s\S]*Par virement[\s\S]*Par chèque[\s\S]*article L111-8/u,
      );
    expect(await read('demeure')).toContain('Lettre recommandée avec accusé de réception');
    expect(await read('amiable')).not.toContain('Lettre recommandée');
    expect(await read('echeancier')).toMatch(/Calendrier des échéances[\s\S]*Créance à ce jour[\s\S]*Par virement[\s\S]*article L111-8/u);
    // A settled case is asked for nothing more.
    const settled = await read('attestation');
    expect(settled).toContain('Détail des règlements reçus');
    expect(settled).not.toMatch(/Par virement|L111-8/u);
  });
});
