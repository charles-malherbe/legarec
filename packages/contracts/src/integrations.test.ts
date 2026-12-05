import { describe, expect, it } from 'vitest';
import { integrationStates } from './settingsCatalogue';

describe('the state of the integrations (05/12/2026)', () => {
  it('asks for the keys still to type, and counts what works', () => {
    const none = integrationStates(new Set());
    expect(none.states.Resend).toEqual({ text: 'Clé à saisir', tone: 'warning' });
    expect(none.states['OVHcloud Object Storage']).toEqual({ text: 'Fichiers sur le serveur', tone: 'warning' });
    expect(none.states['Données entreprises']).toEqual({ text: 'Registres publics · sans clé', tone: 'success' });
    expect(none.active).toBe(1);
    expect(none.hooks).toBe('Aucun point de terminaison actif');
  });
  it('needs every key of a service, and tells the test account of MySendingBox apart', () => {
    const some = integrationStates(new Set(['RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET', 'S3_ACCESS_KEY', 'MYSENDINGBOX_TEST_API_KEY', 'OVH_API_APP_KEY']));
    expect(some.states.Resend).toEqual({ text: 'Connecté', tone: 'success' });
    expect(some.states['OVHcloud Object Storage']).toEqual({ text: 'Fichiers sur le serveur', tone: 'warning' });
    expect(some.states['OVH MX Plan']).toEqual({ text: 'Clé à saisir', tone: 'warning' });
    expect(some.states.MySendingBox).toEqual({ text: 'Test seulement', tone: 'warning' });
    expect(some.active).toBe(2);
    expect(some.hooks).toBe('Événements de Resend reçus (envois, rebonds)');
  });
});
