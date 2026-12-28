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
 * The templates are managed in Paramètres › Modèles de documents alone (28/12/2026): no page carries a button or a link
 * that leads there, and Facturation no longer hands a template as a Word file.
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

  it('offers no Word file in Facturation and no link to a template under a sheet or a letter', async () => {
    openAs('cl', '/facturation');
    await screen.findByRole('heading', { level: 1, name: 'Facturation' });
    expect(screen.queryByRole('button', { name: 'Modèles Word' })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Modifier le modèle/u })).toBeNull();
    openAs('cl', '/documents/rediger');
    await screen.findByRole('radiogroup', { name: 'Modèle' }, { timeout: 10_000 });
    expect(screen.queryByRole('link', { name: /Voir le modèle/u })).toBeNull();
  });
});
