import { describe, expect, it } from 'vitest';
import { guesses } from './formats';

const locals = (...args: Parameters<typeof guesses>) => guesses(...args).map((guess) => guess.local);

describe('the addresses a name may have', () => {
  it('follows the usual formats, the most likely first', () => {
    expect(locals('Marie', 'Dubreuil')).toEqual([
      'marie.dubreuil',
      'mdubreuil',
      'm.dubreuil',
      'marie',
      'dubreuil.marie',
      'mariedubreuil',
      'marie-dubreuil',
      'dubreuil',
      'marie_dubreuil',
      'dubreuilm',
      'marie.d',
    ]);
  });
  it.each([
    ['Zoé', 'Lefèvre', 'zoe.lefevre'],
    ['Jean-François', 'Nuñez', 'jean-francois.nunez'],
    ['Jean-François', 'Nuñez', 'jeanfrancois.nunez'],
    ['Jean-François', 'Nuñez', 'jean.nunez'],
    ['Anne', 'Martin-Durand', 'anne.martin-durand'],
    ['Anne', 'Martin Durand', 'anne.martindurand'],
    ['Anne', 'Martin Durand', 'anne.martin'],
    ['Paul', 'de La Tour', 'paul.delatour'],
    ['Paul', 'de La Tour', 'paul.tour'],
    ['Inès', 'D’Été', 'ines.dete'],
    ['Inès', "D'Été", 'ines.ete'],
    ['Cœur', 'Straße', 'coeur.strasse'],
    ['M. Paul', 'Łukasz', 'paul.lukasz'],
  ])('%s %s may be %s', (first, last, local) => expect(locals(first, last)).toContain(local));
  it('asks few questions, and only in the format of the domain when it is known', () => {
    expect(locals('Jean-François Marie', 'de La Tour-Martin').length).toBeLessThanOrEqual(12);
    expect(locals('Jean-François', 'Nuñez', 'pnom')).toEqual(['jnunez']);
    expect(locals('Marie', 'Dubreuil', 'p.nom')).toEqual(['m.dubreuil']);
  });
  it('makes nothing of nothing', () => {
    expect(locals(undefined, undefined)).toEqual([]);
    expect(locals('Li', undefined)).toEqual([]);
    expect(locals(undefined, 'Dubreuil')).toEqual(['dubreuil']);
    expect(locals('明', '王')).toEqual([]);
  });
});
