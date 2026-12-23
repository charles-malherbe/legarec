import { afterEach, describe, expect, it, vi } from 'vitest';
import { openExternal, saveFile, toTelHref } from './index';

it('builds international tel links', () => {
  expect(toTelHref('01 87 88 02 98')).toBe('tel:+33187880298');
});
it('refuses non-https links', () => {
  expect(() => openExternal('javascript:alert(1)')).toThrow();
});
it('hands a file to the application for phones, which cannot download (24/12/2026)', async () => {
  const share = vi.fn<(file: unknown) => Promise<void>>().mockResolvedValue();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
  vi.stubGlobal('Capacitor', { Plugins: { Files: { share } } });
  try {
    saveFile(new Blob(['a;b'], { type: 'text/csv;charset=utf-8' }), 'export.csv');
    await vi.waitFor(() => expect(share).toHaveBeenCalledWith({ name: 'export.csv', type: 'text/csv', data: btoa('a;b') }));
    expect(click).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    click.mockRestore();
  }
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

describe('the sector of a company, read from its main activity (18/12/2026)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const companyOf = async (activity: string | null) => {
    const { findCompany } = await import('./publicData');
    const found = { siren: '552100554', nom_complet: 'EXEMPLE', activite_principale: activity, siege: { siret: '55210055400013' } };
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ results: [found] })));
    return findCompany('552100554');
  };

  it.each([
    ['NAF rév. 2', '46.73A', 'Commerce de gros (commerce interentreprises) de bois et de matériaux de construction'],
    ['NAF 2025, a class split in several', '46.83G', 'Commerce de gros de bois et matériaux de construction'],
    ['NAF 2025, a class left whole', '46.82Y', 'Commerce de gros de minerais et de métaux'],
  ])('%s: %s has its official title', async (_nomenclature, activity, sector) => {
    expect(await companyOf(activity)).toMatchObject({ activity, sector });
  });

  it.each(['99.99Z', '99.99Y', '46.73', 'constructor'])('the unknown code %s is kept, without a title', async (activity) => {
    expect(await companyOf(activity)).toMatchObject({ activity, sector: '' });
  });

  it('a company without an activity has neither', async () => {
    expect(await companyOf(null)).toMatchObject({ activity: '', sector: '' });
  });

  it('every code of both nomenclatures finds the title of its own', async () => {
    const { NAF_SUBCLASSES } = await import('./naf');
    const { NAF_2025_SUBCLASSES } = await import('./naf2025');
    const titles = [...Object.entries(NAF_SUBCLASSES), ...Object.entries(NAF_2025_SUBCLASSES)];
    expect(new Set(titles.map(([activity]) => activity)).size).toBe(732 + 747);
    // The card of a company reads the same tables as the search (21/12/2026).
    const { sectorOf } = await import('./publicData');
    for (const [activity, sector] of titles) {
      expect(await companyOf(activity)).toMatchObject({ activity, sector });
      expect(await sectorOf(activity)).toBe(sector);
    }
  });
});

it('shortens the title of an activity to 40 characters, in both nomenclatures (21/12/2026)', async () => {
  const { sectorOf, shortSectorOf } = await import('./publicData');
  const { NAF_SUBCLASSES } = await import('./naf');
  const { NAF_2025_SUBCLASSES } = await import('./naf2025');
  for (const activity of [...Object.keys(NAF_SUBCLASSES), ...Object.keys(NAF_2025_SUBCLASSES)]) {
    const short = await shortSectorOf(activity);
    expect(short, activity).not.toBe('');
    expect(short.length, activity).toBeLessThanOrEqual(40);
  }
  expect(await shortSectorOf('46.73A')).toBe('Com. gros bois & matériaux construction');
  expect(await shortSectorOf('43.39Z')).toBe(await sectorOf('43.39Z'));
  expect(await shortSectorOf('')).toBe('');
});
