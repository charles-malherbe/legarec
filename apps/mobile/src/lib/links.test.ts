import { describe, expect, it } from 'vitest';
import { redirectSystemPath } from '../app/+native-intent';

describe('links from outside', () => {
  it.each([
    ['https://espace.legarec.fr/debiteurs/demo?onglet=factures', '/debiteurs/demo'],
    ['legarec-demo:///debiteurs/demo', '/debiteurs/demo'],
    ['legarec://relances', '/relances'],
    ['legarec-demo://depots', '/depots'],
    ['https://espace.legarec.fr/compte?onglet=securite', '/compte'],
    ['/creanciers/md', '/creanciers/md'],
    ['https://espace.legarec.fr/reinitialisation/abc', '/'],
    ['https://espace.legarec.fr.ailleurs.example/debiteurs/demo', '/'],
    ['legarec://debiteurs/../../x', '/'],
  ])('%s opens %s', (path, route) => expect(redirectSystemPath({ path, initial: true })).toBe(route));
});
