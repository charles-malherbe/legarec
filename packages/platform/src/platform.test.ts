import { expect, it } from 'vitest';
import { openExternal, toTelHref } from './index';

it('builds international tel links', () => {
  expect(toTelHref('01 87 88 02 98')).toBe('tel:+33187880298');
});
it('refuses non-https links', () => {
  expect(() => openExternal('javascript:alert(1)')).toThrow();
});
it('compares the address typed on a case with the one the register gives (lot 8)', async () => {
  const { sameAddress } = await import('./publicData');
  const place = { line: '14 Avenue des Tilleuls, Bâtiment B', postalCode: '69003', city: 'Lyon' };
  expect(sameAddress('Bâtiment B, 14 av. des Tilleuls, 69003 LYON', place)).toBe(true);
  expect(sameAddress('14 avenue des tilleuls\n69003 Lyon', place)).toBe(true);
  expect(sameAddress('BP 12345, 14 bd des Tilleuls, 69003 Lyon', { ...place, line: '14 Boulevard des Tilleuls' })).toBe(true);
  expect(sameAddress('14B r. Haute, 69003 Lyon', { line: '14 bis Rue Haute', postalCode: '69003', city: 'Lyon' })).toBe(true);
  expect(sameAddress('12 allee des Pins, 69003 Lyon', { line: '12 Allée des Pins', postalCode: '69003', city: 'Lyon' })).toBe(true);
  // Another number, street, postal code or commune; no postal code; a register that names no street.
  expect(sameAddress('16 avenue des Tilleuls, 69003 Lyon', place)).toBe(false);
  expect(sameAddress('14 rue des Tilleuls, 69003 Lyon', place)).toBe(false);
  expect(sameAddress('14 avenue des Tilleuls, 69002 Lyon', place)).toBe(false);
  expect(sameAddress('14 avenue des Tilleuls, 69003 Villeurbanne', place)).toBe(false);
  expect(sameAddress('14 avenue des Tilleuls, Lyon', place)).toBe(false);
  expect(sameAddress('69003 Lyon', { line: '', postalCode: '69003', city: 'Lyon' })).toBe(false);
});
it('computes the French VAT number of a SIREN', async () => {
  const { vatNumberOf } = await import('./publicData');
  expect(vatNumberOf('130 025 265')).toBe('FR07130025265');
  expect(vatNumberOf('552120222')).toBe('FR27552120222');
  expect(vatNumberOf('12345')).toBe('');
});
