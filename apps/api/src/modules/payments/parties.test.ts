import { describe, expect, it } from 'vitest';
import { partiesOf } from './parties';

const row = {
  debtorSiret: '73282900700015',
  debtorAddress: '12 rue des Forges\nBâtiment B',
  debtorPostalCode: '21000',
  debtorCity: 'Dijon ',
  debtor: { name: 'Boulangerie Rivaud', kind: 'COMPANY', siren: null },
  creditor: { name: 'Matériaux Delta', address: '1 rue du Port', postalCode: '69003', city: 'Lyon', siren: '732829007' },
};
const plain = (text: string | undefined) => text?.replace(/\s/gu, ' ');

describe('the parties of a receipt and of a payment plan', () => {
  it('names each with its address and its SIREN, read from the SIRET when the company has no other', () => {
    const { creditor, debtor } = partiesOf(row);
    expect([creditor.name, creditor.address, plain(creditor.siren)]).toEqual(['Matériaux Delta', '1 rue du Port, 69003 Lyon', '732 829 007']);
    expect([debtor.name, debtor.address, plain(debtor.siren)]).toEqual(['Boulangerie Rivaud', '12 rue des Forges, Bâtiment B, 21000 Dijon', '732 829 007']);
  });

  it('prints no SIREN of an individual, and nothing of what is not known', () => {
    const individual = partiesOf({ ...row, debtor: { name: 'Jean Rivaud', kind: 'INDIVIDUAL', siren: '732829007' } });
    expect(individual.debtor.siren).toBe('');
    const bare = partiesOf({ ...row, debtorSiret: null, debtorAddress: null, debtorPostalCode: null, debtorCity: null });
    expect(bare.debtor).toEqual({ name: 'Boulangerie Rivaud', address: '', siren: '' });
  });
});
