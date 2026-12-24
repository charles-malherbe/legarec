import { describe, expect, it } from 'vitest';
import { late, routeOf } from './cases';
import { matches } from './text';

describe('links of the server', () => {
  it.each([
    ['/debiteurs/demo', '/debiteurs/demo'],
    ['/debiteurs/51233487100088?onglet=factures', '/debiteurs/51233487100088'],
    ['/creanciers/md', '/creanciers/md'],
    ['/debiteurs?onglet=en-retard', '/debiteurs'],
    ['/', '/'],
    ['/debiteurs/nouveau', null],
    ['/creanciers/md/modifier', null],
    ['/relances', '/relances'],
    ['/echeanciers?onglet=clos', '/echeanciers'],
    ['/appels', '/appels'],
    ['/e-mails', '/e-mails'],
    ['/sms', '/sms'],
    ['/contentieux', '/contentieux'],
    ['/documents', null],
    ['https://ailleurs.example/debiteurs/demo', null],
  ])('%s opens %s', (href, route) => expect(routeOf(href)).toBe(route));
});

describe('lists', () => {
  it('finds every word, whatever the accents, and a number with or without its spaces', () => {
    const text = 'Énergies Rhône 626 018 154 Énergie';
    expect(matches('', text)).toBe(true);
    expect(matches('rhone energies', text)).toBe(true);
    expect(matches('626018', text)).toBe(true);
    expect(matches('delta', text)).toBe(false);
  });
  it('says a delay only when there is one', () => {
    expect([late(null), late(0), late(12)]).toEqual([null, null, '12 j de retard']);
  });
});
