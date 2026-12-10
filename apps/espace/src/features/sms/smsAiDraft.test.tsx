import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetMessages } from '../../mocks/routes/messages';
import { mockApi, openAs } from '../../testing';

mockApi();
beforeEach(() => resetMessages());

describe('the draft of the assistant for an SMS (question 376)', () => {
  it('is asked, shown marked as proposed, applied to the field by a click and undone', async () => {
    openAs('cl', '/sms');
    const field = await screen.findByLabelText('Votre SMS');
    await userEvent.type(field, 'Mon texte');
    await userEvent.click(screen.getByRole('button', { name: 'Brouillon IA' }));
    const card = within(await screen.findByRole('region', { name: 'Brouillon IA' }));
    expect(card.getByText('Proposé par l’IA, à vérifier')).toBeVisible();
    expect(card.getByText(/Nous notons votre paiement prévu cette semaine/u)).toBeVisible();
    // Nothing is put in the SMS, nor sent, without a click.
    expect(field).toHaveValue('Mon texte');
    await userEvent.click(card.getByRole('button', { name: 'Appliquer' }));
    expect(field).toHaveValue('Bonjour, merci pour votre message. Nous notons votre paiement prévu cette semaine. Bonne journée.');
    expect(card.getByText(/Brouillon inséré dans votre SMS/u)).toBeVisible();
    await userEvent.click(card.getByRole('button', { name: 'Annuler' }));
    expect(field).toHaveValue('Mon texte');
  });

  it('may be ignored', async () => {
    openAs('cl', '/sms');
    await userEvent.click(await screen.findByRole('button', { name: /Julie Mercier/u }));
    const card = within(await screen.findByRole('region', { name: 'Brouillon IA' }));
    await userEvent.click(card.getByRole('button', { name: 'Ignorer' }));
    expect(card.getByText('Brouillon ignoré.')).toBeVisible();
    expect(screen.getByLabelText('Votre SMS')).toHaveValue('');
  });
});
