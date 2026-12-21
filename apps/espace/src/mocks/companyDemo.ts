import type { CompanyRecord } from '@legarec/contracts';

/** The register of companies for the simulation (19/12/2026), fictitious: Nordis Logistique has ceased; the others have not been read yet. */
const record = (siren: string, name: string, more: Partial<CompanyRecord> = {}): CompanyRecord => ({
  siren,
  name,
  active: true,
  ceasedOn: null,
  createdOn: '2011-05-16',
  legalCategory: '5710',
  activity: '46.73A',
  workforce: '12',
  size: 'PME',
  siret: `${siren}00010`,
  street: '18 RUE DES FORGES',
  postalCode: '69007',
  city: 'LYON',
  managers: [],
  checkedAt: '2026-11-20T08:07:00.000Z',
  ...more,
});
export const debtorCompanyDemo = (caseId: string, siren: string): CompanyRecord | null =>
  caseId === 'nordis'
    ? record(siren, 'NORDIS LOGISTIQUE', {
        active: false,
        ceasedOn: '2026-09-30',
        activity: '52.29B',
        workforce: '03',
        street: '4 QUAI DU PORT FLUVIAL',
        postalCode: '59000',
        city: 'LILLE',
        managers: [{ name: 'PAUL LEROUX', role: 'Président de SAS' }],
      })
    : null;
export const creditorCompanyDemo = (creditorId: string, siren: string): CompanyRecord | null => (creditorId === 'md' ? record(siren, 'MATERIAUX DELTA') : null);
