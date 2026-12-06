import { describe, expect, it } from 'vitest';
import { companyRegister, sameEstablishment, type Establishment } from '../../letters/companies';

const to = { name: 'Débiteur', lines: ['Bâtiment B', '14 avenue des Tilleuls'], postalCode: '69003', city: 'Lyon' };
const known: Establishment = { siret: '55310000100012', active: true, street: '14 AV DES TILLEULS', postalCode: '69003', city: 'LYON 3EME' };

describe('an establishment of the register (question 112)', () => {
  it('is that of the letter: same postal code, same commune, every word of its street', () => {
    expect(sameEstablishment(to, known)).toBe(true);
    expect(sameEstablishment({ ...to, city: 'LYON CEDEX 03' }, known)).toBe(true);
    expect(sameEstablishment({ ...to, lines: ['14, Av. des Tilleuls'] }, known)).toBe(true);
    expect(sameEstablishment(to, { ...known, street: '16 AV DES TILLEULS' })).toBe(false);
    expect(sameEstablishment(to, { ...known, postalCode: '69002' })).toBe(false);
    expect(sameEstablishment(to, { ...known, city: 'VILLEURBANNE' })).toBe(false);
    expect(sameEstablishment(to, { ...known, active: false })).toBe(false);
    expect(sameEstablishment(to, { ...known, street: '' })).toBe(false);
  });

  it('is read by its SIRET alone, and anything unclear is unknown', async () => {
    const asked: string[] = [];
    const answer = (body: unknown, status = 200) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
    let next = answer({
      results: [
        {
          etat_administratif: 'A',
          siege: { siret: '55310000100020', etat_administratif: 'A', numero_voie: '1', type_voie: 'RUE', libelle_voie: 'DU SIEGE', code_postal: '75001', libelle_commune: 'PARIS 1' },
          matching_etablissements: [
            { siret: '55310000100012', etat_administratif: 'A', numero_voie: '14', type_voie: 'AV', libelle_voie: 'DES TILLEULS', code_postal: '69003', libelle_commune: 'LYON 3EME' },
          ],
        },
      ],
    });
    const register = companyRegister((url) => (asked.push(url), next()));
    expect(await register('55310000100012')).toEqual(known);
    expect(asked).toEqual(['https://recherche-entreprises.api.gouv.fr/search?q=55310000100012&per_page=1&page=1']);
    expect(await register('553100001')).toBeNull();
    next = answer({ results: [] });
    expect(await register('55310000100012')).toBeNull();
    next = answer({}, 500);
    expect(await register('55310000100012')).toBeNull();
    next = () => Promise.reject(new Error('cut'));
    expect(await register('55310000100012')).toBeNull();
  });
});
