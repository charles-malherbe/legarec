import { expect, it } from 'vitest';
import { maintenanceEnd } from './settingsCatalogue';
it('reads « Retour prévu » in Paris time, summer and winter, and refuses what is not a date', () => {
  expect(maintenanceEnd('13/12/2026 14:30')?.toISOString()).toBe('2026-12-13T13:30:00.000Z');
  expect(maintenanceEnd('01/07/2026 09h05')?.toISOString()).toBe('2026-07-01T07:05:00.000Z');
  expect(maintenanceEnd('31/02/2026 10:00')).toBeNull();
  expect(maintenanceEnd('demain')).toBeNull();
});
