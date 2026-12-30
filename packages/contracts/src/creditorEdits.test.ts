import { describe, expect, it } from 'vitest';
import { creditorEdits } from './creditorEdits';

const identity = {
  legalName: 'Matériaux Delta SAS',
  name: 'Matériaux Delta',
  sector: '',
  vatNumber: '',
  address: '12 rue des Artisans',
  postalCode: '69007',
  city: 'Lyon',
  managerId: null,
  portalEnabled: true,
};
const contacts = [{ name: 'Claire Besson', title: '', email: 'c.besson@example.com', phone: '', isMain: true }];
const file = { siren: '401228975', identity, contacts };

describe('what has been changed on the form of a creditor', () => {
  it('names nothing when only the spaces of the SIREN differ', () => {
    expect(creditorEdits(file, { ...file, siren: '401 228 975' })).toEqual([]);
  });
  it('names each field by its label, in the order of the form', () => {
    expect(
      creditorEdits(file, {
        siren: '512334871',
        identity: { ...identity, city: 'Villeurbanne', portalEnabled: false },
        contacts: [{ ...contacts[0]!, title: 'Directrice' }],
      }),
    ).toEqual(['SIREN', 'Ville', 'Espace créancier', 'Interlocuteurs']);
  });
});
