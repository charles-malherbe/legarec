import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetScenarios } from '../../mocks/routes/scenarios';
import { resetSettings } from '../../mocks/routes/settings';
import { call, mockApi, openAs } from '../../testing';

mockApi();
afterEach(() => {
  resetScenarios();
  resetSettings();
});
/** The card « Scénarios de relance » of Paramètres › Scénarios de relance. */
const card = async () => within((await screen.findByRole('heading', { name: 'Scénarios de relance', level: 2 })).closest('section')!);
/** The line of one scenario, by its name. */
const line = async (name: string) => within((await (await card()).findByRole('heading', { name, level: 3 })).closest('li')!);

describe('Paramètres › Scénarios de relance (13/12/2026)', () => {
  it('lists the two of the catalogue with their steps; the six switches of before are gone', async () => {
    openAs('ad', '/parametres/scenarios');
    const business = await line('Professionnels (B2B), standard');
    expect(business.getByText('Catalogue')).toBeVisible();
    expect(business.getByText(/5 étapes actives sur 6/u)).toBeVisible();
    expect(business.queryByRole('button', { name: 'Masquer' })).toBeNull();
    // The steps at a glance, before any click (14/12/2026).
    expect(within(business.getByRole('list', { name: 'Étapes de « Professionnels (B2B), standard »' })).getAllByRole('listitem')).toHaveLength(6);
    await userEvent.click(business.getByText('Voir l’intitulé des 6 étapes'));
    expect(business.getAllByText('J−3')).toHaveLength(2);
    expect(business.getByText('Mise en demeure')).toBeVisible();
    expect(screen.queryByRole('switch', { name: /Rappel avant échéance/u })).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('creates a scenario of the firm: its steps in the order of their day, a name never twice', async () => {
    openAs('cl', '/parametres/scenarios');
    await userEvent.click(await (await card()).findByRole('button', { name: 'Nouveau scénario' }));
    const form = within(await screen.findByRole('form', { name: 'Nouveau scénario' }));
    await userEvent.type(form.getByLabelText('Nom du scénario'), 'Grands comptes');
    await userEvent.type(form.getByLabelText('Jour de l’étape 1'), '7');
    await userEvent.type(form.getByLabelText('Intitulé de l’étape 1'), 'Rappel amiable');
    await userEvent.click(form.getByRole('button', { name: 'Ajouter une étape' }));
    await userEvent.type(form.getByLabelText('Jour de l’étape 2'), '-3');
    await userEvent.selectOptions(form.getByLabelText('Canal de l’étape 2'), 'SMS');
    await userEvent.type(form.getByLabelText('Intitulé de l’étape 2'), 'Avant l’échéance');
    await userEvent.click(form.getByRole('button', { name: 'Créer le scénario' }));
    expect(await screen.findByText('Scénario créé.')).toBeVisible();
    const created = await line('Grands comptes');
    expect(created.getByText(/2 étapes actives sur 2/u)).toBeVisible();
    await userEvent.click(created.getByText('Voir l’intitulé des 2 étapes'));
    const days = within(created.getByRole('list', { name: 'Étapes de « Grands comptes »' }))
      .getAllByText(/^J[−+]\d+$/u)
      .map((node) => node.textContent);
    expect(days).toEqual(['J−3', 'J+7']);
    // The same name, whatever its case: refused, the form stays open.
    await userEvent.click(await (await card()).findByRole('button', { name: 'Nouveau scénario' }));
    const again = within(await screen.findByRole('form', { name: 'Nouveau scénario' }));
    await userEvent.type(again.getByLabelText('Nom du scénario'), 'GRANDS COMPTES');
    await userEvent.type(again.getByLabelText('Jour de l’étape 1'), '10');
    await userEvent.type(again.getByLabelText('Intitulé de l’étape 1'), 'Appel');
    await userEvent.click(again.getByRole('button', { name: 'Créer le scénario' }));
    expect(await again.findByText('Un scénario porte déjà ce nom.')).toBeVisible();
  });

  it('says what is missing before sending anything', async () => {
    openAs('ad', '/parametres/scenarios');
    await userEvent.click(await (await card()).findByRole('button', { name: 'Nouveau scénario' }));
    const form = within(await screen.findByRole('form', { name: 'Nouveau scénario' }));
    await userEvent.type(form.getByLabelText('Jour de l’étape 1'), 'demain');
    await userEvent.click(form.getByRole('button', { name: 'Créer le scénario' }));
    expect(form.getByLabelText('Nom du scénario')).toHaveAccessibleDescription(/./u);
    expect(form.getByLabelText('Jour de l’étape 1')).toHaveAccessibleDescription(/./u);
    expect(screen.queryByText('Scénario créé.')).toBeNull();
  });

  it('the catalogue keeps its name and clientele; one of the firm is hidden, with « Annuler »', async () => {
    const steps = [{ day: 5, channel: 'CALL', title: 'Appel', active: true }];
    expect((await call('ad', '/reminder-scenarios', { name: 'Saisonnier', audience: 'CONSUMER', steps })).status).toBe(200);
    openAs('ad', '/parametres/scenarios');
    const business = await line('Professionnels (B2B), standard');
    await userEvent.click(business.getByRole('button', { name: 'Modifier' }));
    const form = within(await screen.findByRole('form', { name: 'Modifier « Professionnels (B2B), standard »' }));
    expect(form.getByLabelText('Nom du scénario')).toBeDisabled();
    expect(form.getByLabelText('Clientèle')).toBeDisabled();
    await userEvent.click(form.getByRole('button', { name: 'Annuler' }));
    await userEvent.click((await line('Saisonnier')).getByRole('button', { name: 'Masquer' }));
    expect(await screen.findByText('« Saisonnier » n’est plus proposé pour un nouveau mandat ni un nouveau dossier.')).toBeVisible();
    expect(await (await line('Saisonnier')).findByText('Masqué')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    await waitFor(async () => expect((await line('Saisonnier')).queryByText('Masqué')).toBeNull());
  });

  it('is read by the whole team, written only by those who set the firm', async () => {
    const read = (await (await call('hb', '/reminder-scenarios')).json()) as { canEdit: boolean; items: unknown[] };
    expect(read.canEdit).toBe(false);
    expect(read.items).toHaveLength(2);
    expect(
      (await call('hb', '/reminder-scenarios', { name: 'Interdit', audience: 'BUSINESS', steps: [{ day: 1, channel: 'EMAIL', title: 'x', active: true }] }))
        .status,
    ).toBe(403);
    await waitFor(async () => expect((await (await call('cl', '/reminder-scenarios')).json()) as { canEdit: boolean }).toMatchObject({ canEdit: true }));
  });
});
