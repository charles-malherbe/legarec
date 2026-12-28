import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetSettings } from '../../mocks/routes/settings';
import { resetSteering } from '../../mocks/routes/steering';
import { mockApi, openAs } from '../../testing';

mockApi();
beforeEach(() => {
  resetSteering();
  resetSettings();
});

/**
 * The templates are managed in Paramètres › Modèles de documents alone (28/12/2026): the head of a page no longer carries
 * a button that leads there.
 */
describe('no « Modèles » button in the head of a page (28/12/2026)', () => {
  it.each([
    ['/facturation', 'Facturation'],
    ['/e-mails', 'E-mails'],
    ['/sms', 'Conversations SMS'],
    ['/documents/rediger', 'Rédiger un document'],
  ])('%s', async (path, title) => {
    openAs('cl', path);
    await screen.findByRole('heading', { level: 1, name: title }, { timeout: 10_000 });
    const main = within(screen.getByRole('main'));
    for (const name of ['Modèles', 'Modèles de SMS', 'Gérer les modèles']) expect(main.queryByRole('link', { name }), name).toBeNull();
  });

  it('keeps « Modèles Word » in Facturation, which downloads a file and leads nowhere', async () => {
    openAs('cl', '/facturation');
    expect(await screen.findByRole('button', { name: 'Modèles Word' })).toBeVisible();
  });
});
