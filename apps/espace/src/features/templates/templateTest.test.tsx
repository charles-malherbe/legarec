import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { resetTemplates } from '../../mocks/routes/templates';
import { mockApi, openAs } from '../../testing';

const server = mockApi();
afterEach(() => resetTemplates());
const TEST = '/api/templates/:id/test';
const ask = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'M’envoyer un test' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Envoyer le test' }));
};

describe('« M’envoyer un test » of a template (question 210)', () => {
  it('greys the test of a text template, which the API never sends', async () => {
    openAs('cl', '/parametres/modeles/sms');
    const button = await screen.findByRole('button', { name: 'M’envoyer un test' });
    expect(button).toHaveAccessibleDescription('Bientôt disponible : l’envoi d’un test de SMS n’est pas encore relié à l’espace.');
    await userEvent.click(button);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('sends the test of an e-mail template', async () => {
    openAs('cl', '/parametres/modeles/rappel');
    expect(await screen.findByRole('button', { name: 'M’envoyer un test' })).not.toHaveAttribute('data-soon');
    await ask();
    expect(await screen.findByText('Test envoyé à votre adresse.')).toBeVisible();
  });

  it.each([
    ['TEMPLATE_INCOMPLETE', 409, 'Le texte du modèle contient encore des valeurs entre crochets : complétez-le avant d’envoyer un test.'],
    ['FIRM_INCOMPLETE', 409, 'Des valeurs du cabinet sont encore entre crochets : complétez-les dans Paramètres › Cabinet avant d’envoyer un test.'],
    ['SERVICE_NOT_READY', 409, 'Le service d’envoi des e-mails n’est pas encore configuré : le test ne peut pas partir.'],
    ['TOO_MANY', 429, 'Trop de tests envoyés en une heure : réessayez plus tard.'],
  ])('says why the API refused it (%s) and closes the confirmation', async (code, status, text) => {
    server.use(http.post(TEST, () => HttpResponse.json({ code }, { status })));
    openAs('cl', '/parametres/modeles/rappel');
    await ask();
    expect(await screen.findByText(text)).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByText('Test envoyé à votre adresse.')).toBeNull();
  });

  it('keeps the confirmation open with the usual message after any other failure', async () => {
    server.use(http.post(TEST, () => new HttpResponse(null, { status: 500 })));
    openAs('cl', '/parametres/modeles/rappel');
    await ask();
    expect(await within(await screen.findByRole('alertdialog')).findByText('L’action n’a pas abouti. Rien n’a été enregistré : réessayez.')).toBeVisible();
  });
});
