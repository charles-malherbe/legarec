import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetMessages } from '../../mocks/routes/messages';
import { wholeText } from '../../../../../packages/ui/src/testing';
import { call, mockApi, openAs } from '../../testing';

mockApi();
beforeEach(() => resetMessages());
const inDialog = async () => within(await screen.findByRole('alertdialog'));

describe('a new SMS', () => {
  it('adds the address of the payment portal given by the API, never a value between brackets', async () => {
    openAs('cl', '/sms');
    await userEvent.type(await screen.findByLabelText('Votre SMS'), 'Bonjour, voici votre espace :');
    expect(screen.getByRole('checkbox', { name: 'Ajouter le lien de l’espace paiement' })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Bonjour, voici votre espace : paiement.legarec.fr STOP : répondez STOP')).toBeVisible();
    expect(dialog.queryByText(/\[LIEN/u)).toBeNull();
  });

  it('starts from a template filled with the case, its address said once, and gives back what was typed (30/12/2026)', async () => {
    openAs('cl', '/sms');
    const field = await screen.findByLabelText('Votre SMS');
    await userEvent.type(field, 'Bonjour');
    const choice = screen.getByRole('combobox', { name: 'Modèle' });
    await waitFor(() => expect(choice).toBeEnabled());
    await userEvent.click(choice);
    await userEvent.click(await screen.findByRole('option', { name: /^SMS rappel/u }));
    const text = (field as HTMLTextAreaElement).value;
    expect(text).toMatch(/^Legarec : votre dossier, (SIREN \d{3} \d{3} \d{3}|réf\. \S+), reste à régler\. .* sur paiement\.legarec\.fr\.$/u);
    expect(screen.getByRole('checkbox', { name: 'Ajouter le lien de l’espace paiement' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect((await inDialog()).getByText(wholeText(`${text} STOP : répondez STOP`))).toBeVisible();
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Annuler' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    expect(field).toHaveValue('Bonjour');
  });

  it('waits for the value between brackets of a quick answer to be replaced', async () => {
    openAs('cl', '/sms');
    const field = await screen.findByLabelText('Votre SMS');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer une promesse' }));
    expect(screen.getByText('Remplacez [DATE] avant l’envoi.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, 'Merci, nous notons votre règlement prévu le 12/12/2026.');
    expect(screen.queryByText(/^Remplacez/u)).toBeNull();
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeEnabled();
  });

  it('is refused by the simulations, as by the API, with a value between brackets', async () => {
    const { threads } = (await (await call('cl', '/sms')).json()) as { threads: { id: string; linked: boolean; canAct?: boolean }[] };
    const thread = threads.find((item) => item.linked && item.canAct)!;
    expect((await call('cl', `/sms/${thread.id}/messages`, { text: 'Votre espace : [LIEN ESPACE DEBITEUR].' })).status).toBe(422);
    expect((await call('cl', `/sms/${thread.id}/messages`, { text: 'Votre espace : paiement.legarec.fr' })).status).toBe(204);
  });
});

describe('no conversation to show (24/12/2026)', () => {
  it('keeps the frame as tall as its message, without an empty heading', async () => {
    openAs('hb', '/sms');
    const list = await screen.findByRole('region', { name: 'Conversations' });
    expect(await within(list).findByText(/affichées?$/u)).toBeVisible();
    expect(list.parentElement).not.toHaveAttribute('data-empty');
    // No search field of its own (28/12/2026): a tab without any conversation empties the list.
    expect(screen.queryByRole('searchbox')).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: /^Non rattachés/u }));
    expect(await screen.findByText('Aucune conversation')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Conversations' }).parentElement).toHaveAttribute('data-empty');
    expect(screen.queryByText(/affichées?$/u)).toBeNull();
  });
});
