import { describe, expect, it } from 'vitest';
import { NAF_SUBCLASSES } from '@legarec/platform/naf';
import { NAF_2025_SUBCLASSES } from '@legarec/platform/naf2025';
import type { Unit } from './client';
import { activitiesOf } from './labels';
import { nameSimilarity, pick, rank } from './matching';

const unit = (siren: string, name: string, postal: string, more: Partial<Unit> = {}) =>
  ({
    siren,
    nom_raison_sociale: name,
    nom_complet: name,
    sigle: null,
    etat_administratif: 'A',
    siege: {
      siret: `${siren}00011`,
      adresse: null,
      code_postal: postal,
      libelle_commune: postal === '69003' ? 'LYON' : 'PARIS',
      etat_administratif: 'A',
      nom_commercial: null,
      liste_enseignes: [],
    },
    matching_etablissements: [],
    ...more,
  }) as Unit;

describe('nameSimilarity', () => {
  it.each([
    ['Société Exemple SAS', 'EXEMPLE'],
    ['Boulangerie de l’Étoile', 'BOULANGERIE ETOILE'],
    ['Durand & Fils', 'DURAND ET FILS SARL'],
    ['E.D.F.', 'EDF'],
    ['Mon Exemple', 'MONEXEMPLE'],
    ['Fils Durand', 'DURAND FILS'],
    ['Cœur de Ville', 'COEUR VILLE'],
  ])('« %s » is « %s »', (a, b) => expect(nameSimilarity(a, b)).toBe(1));

  it('is never 1 for two names that differ', () => {
    expect(nameSimilarity('Exemple Conseil', 'Exemple Conseils')).toBeGreaterThan(0.85);
    expect(nameSimilarity('Exemple Conseil', 'Exemple Conseils')).toBeLessThan(1);
    expect(nameSimilarity('Exemple', 'Dubreuil Transports')).toBeLessThan(0.5);
    expect(nameSimilarity('', 'Exemple')).toBe(0);
  });
});

describe('rank and pick', () => {
  it('an exact name at the right address is sure; without an address, only probable; elsewhere, a candidate', () => {
    const units = [unit('552100554', 'EXEMPLE', '75008')];
    expect(pick(rank(units, 'Exemple', { postalCode: '75008' }))).toMatchObject({ confidence: 0.92 });
    expect(pick(rank(units, 'Exemple', { city: 'Paris 8e' }))).toMatchObject({ confidence: 0.92 });
    expect(pick(rank(units, 'Exemple', {}))).toMatchObject({ confidence: 0.75 });
    expect(pick(rank(units, 'Exemple', { postalCode: '69003' }))).toBeNull();
    expect(rank(units, 'Exemple', { postalCode: '69003' })).toMatchObject([{ eligible: false }]);
  });

  it('does not choose between two namesakes', () => {
    const units = [unit('552100554', 'EXEMPLE', '75008'), unit('732829320', 'EXEMPLE SARL', '75008')];
    expect(pick(rank(units, 'Exemple', { postalCode: '75008' }))).toBeNull();
    expect(rank(units, 'Exemple', {})).toHaveLength(2);
  });

  it('the address tells two namesakes apart', () => {
    const units = [unit('552100554', 'EXEMPLE', '75008'), unit('732829320', 'EXEMPLE', '69003')];
    expect(pick(rank(units, 'Exemple', { postalCode: '69003' }))?.unit.siren).toBe('732829320');
  });

  it('a company that has ceased gives way to a living one', () => {
    const units = [unit('552100554', 'EXEMPLE', '75008', { etat_administratif: 'C' }), unit('732829320', 'EXEMPLE', '75008')];
    expect(pick(rank(units, 'Exemple', { postalCode: '75008' }))?.unit.siren).toBe('732829320');
  });

  it('the SCI that owns the walls is not the company', () => {
    const units = [unit('552100554', 'EXEMPLE', '75008'), unit('732829320', 'SCI EXEMPLE', '75008')];
    expect(pick(rank(units, 'Exemple', { postalCode: '75008' }))?.unit.siren).toBe('552100554');
    expect(pick(rank(units, 'SCI Exemple', { postalCode: '75008' }))?.unit.siren).toBe('732829320');
  });

  it('an address withheld by the register contradicts nothing', () => {
    const hidden = unit('552100554', 'EXEMPLE', '75008');
    const units = [{ ...hidden, siege: { ...hidden.siege!, code_postal: null, libelle_commune: null } }];
    expect(pick(rank(units, 'Exemple', { postalCode: '75008' }))).toMatchObject({ confidence: 0.75 });
  });

  it('leaves out a company found by the name of its director only', () => {
    expect(rank([unit('552100554', 'TRANSPORTS DUBREUIL', '75008')], 'Exemple Conseil', {})).toEqual([]);
  });
});

describe('the two nomenclatures of activities', () => {
  it('share no code, so that a code tells which one it is', () => {
    expect(Object.keys(NAF_2025_SUBCLASSES)).toHaveLength(747);
    expect(Object.keys(NAF_2025_SUBCLASSES).filter((code) => code in NAF_SUBCLASSES)).toEqual([]);
    expect(Object.keys(NAF_2025_SUBCLASSES).every((code) => /^\d{2}\.\d{2}[GHJKLY]$/u.test(code))).toBe(true);
    expect(Object.keys(NAF_SUBCLASSES).some((code) => /[GHJKLY]$/u.test(code))).toBe(false);
  });

  it('are both read in 2026', () => {
    const { current, next } = activitiesOf(unit('552100554', 'EXEMPLE', '75008', { activite_principale: '70.10Z', activite_principale_naf25: '70.10Y' }));
    expect(current).toEqual({ code: '70.10Z', label: NAF_SUBCLASSES['70.10Z'], revision: 'NAF rév. 2' });
    expect(next).toEqual({ code: '70.10Y', label: NAF_2025_SUBCLASSES['70.10Y'], revision: 'NAF 2025' });
  });

  it('from January 2027, the main field alone gives NAF 2025', () => {
    const { current, next } = activitiesOf(unit('552100554', 'EXEMPLE', '75008', { activite_principale: '70.10Y', activite_principale_naf25: null }));
    expect(current).toMatchObject({ code: '70.10Y', revision: 'NAF 2025' });
    expect(current?.label).toBeTruthy();
    expect(next).toEqual(current);
  });
});
