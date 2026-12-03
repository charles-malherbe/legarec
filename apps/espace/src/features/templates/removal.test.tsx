import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { resetTemplates } from '../../mocks/routes/templates';
import { mockApi, openAs } from '../../testing';

mockApi();
afterEach(() => resetTemplates());

const inDialog = async () => screen.findByRole('alertdialog');

describe('removing a template (03/12/2026)', () => {
  it('removes a billing template from its page, and Facturation no longer offers it', async () => {
    openAs('ad', '/parametres/modeles/fac-com');
    await userEvent.click(await screen.findByRole('button', { name: 'Supprimer le modèle' }));
    const dialog = await inDialog();
    expect(dialog).toHaveTextContent('n’est plus proposé dans Facturation');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Supprimer le modèle' }));
    expect(await screen.findByText('Modèle supprimé.')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Ouvrir : Facture de commission mensuelle' })).toBeNull());
    expect(await screen.findByRole('link', { name: 'Ouvrir : Facture forfaitaire' })).toBeVisible();
    openAs('ad', '/facturation');
    // Once the templates are read, the first one left is chosen.
    await screen.findByRole('radio', { name: /^Refacturation de frais de procédure/u });
    await waitFor(() => expect(screen.queryByRole('radio', { name: /^Facture de commission mensuelle/u })).toBeNull());
    expect(screen.getByRole('radio', { name: /^Refacturation de frais de procédure/u })).toBeChecked();
  });

  it('says why a template the reminders send cannot be removed', async () => {
    openAs('ad', '/parametres/modeles');
    await screen.findByRole('link', { name: 'Ouvrir : Mise en demeure' });
    expect(screen.queryByRole('button', { name: 'Supprimer : Mise en demeure' })).toBeNull();
    expect(screen.getByText(/Scénario standard, étape J\+60, après accord du créancier : ne se supprime pas/u)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Supprimer : Facture forfaitaire' })).toBeVisible();
    openAs('ad', '/parametres/modeles/demeure');
    await screen.findByRole('heading', { name: 'Mise en demeure', level: 1 });
    expect(screen.queryByRole('button', { name: 'Supprimer le modèle' })).toBeNull();
  });
});
