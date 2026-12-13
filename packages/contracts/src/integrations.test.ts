import { describe, expect, it } from 'vitest';
import { integrationStates } from './settingsCatalogue';

describe('the state of the integrations (05/12/2026)', () => {
  it('asks for the keys still to type, and counts what works', () => {
    const none = integrationStates(new Set());
    expect(none.states.Resend).toEqual({ text: 'Clé à saisir', tone: 'warning' });
    expect(none.states['OVHcloud Object Storage']).toEqual({ text: 'Fichiers sur le serveur', tone: 'warning' });
    expect(none.states['Données entreprises']).toEqual({ text: 'Registres publics · sans clé', tone: 'success' });
    // Built into Legarec since 12/12/2026: no key, always there.
    expect(none.states['Signature électronique']).toEqual({ text: 'Intégrée · code à usage unique', tone: 'success' });
    expect(none.states['La Poste']).toEqual({ text: 'Clé à saisir', tone: 'warning' });
    expect(none.active).toBe(2);
    expect(none.hooks).toBe('Aucun point de terminaison actif');
  });
  it('needs every key of a service, and tells the test account of MySendingBox apart', () => {
    const some = integrationStates(new Set(['RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET', 'S3_ACCESS_KEY', 'MYSENDINGBOX_TEST_API_KEY', 'OVH_API_APP_KEY']));
    expect(some.states.Resend).toEqual({ text: 'Connecté', tone: 'success' });
    expect(some.states['OVHcloud Object Storage']).toEqual({ text: 'Fichiers sur le serveur', tone: 'warning' });
    expect(some.states['OVH MX Plan']).toEqual({ text: 'Clé à saisir', tone: 'warning' });
    expect(some.states.MySendingBox).toEqual({ text: 'Test seulement · aucun courrier réel', tone: 'warning' });
    expect(some.active).toBe(3);
    expect(some.hooks).toBe('Événements de Resend reçus (envois, rebonds)');
  });
  it('reads the mode of the server for MySendingBox, never the keys alone', () => {
    const production = new Set(['MYSENDINGBOX_API_KEY']);
    // The production key typed while the server stays in test: no letter leaves for real.
    expect(integrationStates(production).states.MySendingBox).toEqual({ text: 'Serveur en test · clé de test à saisir', tone: 'warning' });
    expect(integrationStates(production).active).toBe(2);
    expect(integrationStates(production, 'production').states.MySendingBox).toEqual({ text: 'Connecté · production', tone: 'success' });
    // The server in production, the firm still in « Test » (05/12/2026): nothing real leaves.
    expect(integrationStates(production, 'production', false).states.MySendingBox).toEqual({ text: 'Cabinet en test · clé de test à saisir', tone: 'warning' });
    expect(integrationStates(production, 'production').active).toBe(3);
    expect(integrationStates(new Set(['MYSENDINGBOX_TEST_API_KEY']), 'production').states.MySendingBox).toEqual({
      text: 'Production · clé à saisir',
      tone: 'warning',
    });
  });
  it('follows the registered letters with La Poste only when they are posted for real (06/12/2026)', () => {
    const keys = new Set(['MYSENDINGBOX_API_KEY', 'LAPOSTE_API_KEY']);
    expect(integrationStates(keys, 'production').states['La Poste']).toEqual({ text: 'Connecté', tone: 'success' });
    expect(integrationStates(keys, 'production').active).toBe(4);
    // The key typed beforehand: nothing asked of La Poste while the letters are test ones.
    for (const inactive of [integrationStates(keys), integrationStates(keys, 'production', false)])
      expect(inactive.states['La Poste']).toEqual({ text: 'Inactif tant que les courriers sont en test', tone: 'neutral' });
    expect(integrationStates(new Set(['MYSENDINGBOX_API_KEY']), 'production').states['La Poste']).toEqual({ text: 'Clé à saisir', tone: 'warning' });
  });
  it('asks Hunter.io only once the verification of the e-mails is in production (13/12/2026)', () => {
    const keys = new Set(['HUNTER_API_KEY']);
    expect(integrationStates(new Set()).states['Hunter.io']).toEqual({ text: 'Clé à saisir', tone: 'warning' });
    expect(integrationStates(keys).states['Hunter.io']).toEqual({ text: 'Inactif tant que la vérification est simulée', tone: 'neutral' });
    expect(integrationStates(keys, 'test', true, true).states['Hunter.io']).toEqual({ text: 'Connecté', tone: 'success' });
    expect(integrationStates(keys, 'test', true, true).active).toBe(3);
  });
});
