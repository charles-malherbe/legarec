import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { axeViolations, enterCode } from '../../../../packages/ui/src/testing';
import { mockApi } from '../testing';
import { App } from './App';

/** Gestures that a person makes twice, or makes wrong. */
const server = mockApi();
const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
const signIn = async (email: string) => {
  await userEvent.type(await screen.findByLabelText('Identifiant'), email);
  await userEvent.type(screen.getByLabelText('Mot de passe'), 'motdepasse12');
  await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
};
const typed = async (label: string, text: string) => userEvent.type(await screen.findByLabelText(label), text);

describe('a refused code', () => {
  it('leaves the field empty, so that the next one is sent whole, typed or pasted', async () => {
    const sent: string[] = [];
    server.use(
      http.post('/api/auth/two-factor', async ({ request }) => {
        sent.push(((await request.clone().json()) as { code: string }).code);
        return undefined;
      }),
    );
    open('/connexion');
    await signIn('support@legarec.fr');
    await userEvent.click(await screen.findByLabelText('Chiffre 1 sur 6'));
    await userEvent.keyboard('000000');
    expect(await screen.findByText(/Code incorrect ou expiré/)).toBeVisible();
    for (let digit = 1; digit <= 6; digit += 1) expect(screen.getByLabelText(`Chiffre ${digit} sur 6`)).toHaveValue('');
    expect(screen.getByLabelText('Chiffre 1 sur 6')).toHaveFocus();
    await userEvent.keyboard('111111');
    await screen.findByText(/Code incorrect ou expiré/);
    await userEvent.click(screen.getByLabelText('Chiffre 1 sur 6'));
    await userEvent.paste('123456');
    // The Developer lands on the Director's home (19/12/2026).
    expect(await screen.findByRole('heading', { name: /^Bonjour / })).toBeVisible();
    expect(sent).toEqual(['000000', '111111', '123456']);
  });
});

describe('a sign-in that took too long', () => {
  it('starts again from the password, and says why', async () => {
    open('/connexion');
    await signIn('support@legarec.fr');
    await screen.findByRole('heading', { name: 'Vérification en deux étapes' });
    server.use(http.post('/api/auth/two-factor', () => HttpResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 })));
    await userEvent.click(screen.getByLabelText('Chiffre 1 sur 6'));
    await userEvent.keyboard('123456');
    expect(await screen.findByText('Votre connexion a expiré : saisissez de nouveau votre mot de passe.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Se connecter' })).toBeEnabled();
  });
});

describe('a click made twice', () => {
  /** The first one is answered, whatever comes after finds the link used. */
  const onceOnly = (path: string, answer: () => Response) => {
    let calls = 0;
    server.use(
      http.post(path, async () => {
        calls += 1;
        const mine = calls;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return mine === 1 ? answer() : HttpResponse.json({ code: 'EXPIRED' }, { status: 410 });
      }),
    );
    return () => calls;
  };

  it('does not lose the backup codes, shown once', async () => {
    open('/activation/jeton');
    await typed('Mot de passe', 'Un-mot-de-passe-9');
    await typed('Confirmer', 'Un-mot-de-passe-9');
    await userEvent.click(screen.getByRole('button', { name: 'Continuer' }));
    const calls = onceOnly('/api/auth/invitation/:token/totp', () => HttpResponse.json({ backupCodes: ['4821-7730'] }));
    await enterCode(/Code à 6 chiffres/, '123456');
    await userEvent.dblClick(screen.getByRole('button', { name: 'Vérifier le code' }));
    expect(await screen.findByText('4821-7730')).toBeVisible();
    expect(calls()).toBe(1);
    expect(screen.queryByText(/a expiré/)).toBeNull();
  });

  it('chooses a password once', async () => {
    open('/reinitialisation/jeton');
    await typed('Nouveau mot de passe', 'Un-mot-de-passe-9');
    await typed('Confirmer le mot de passe', 'Un-mot-de-passe-9');
    const calls = onceOnly('/api/auth/reset/:token', () => new HttpResponse(null, { status: 204 }));
    await userEvent.dblClick(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }));
    expect(await screen.findByText(/Mot de passe modifié/)).toBeVisible();
    expect(calls()).toBe(1);
    expect(screen.queryByText(/a expiré/)).toBeNull();
  });
});

it('asks for the identifier or the address, and sends the link to the address of the account', async () => {
  open('/mot-de-passe-oublie');
  expect(await screen.findByText('Recevez par e-mail un lien valable 1 heure')).toBeVisible();
  await userEvent.type(await screen.findByLabelText(/Identifiant/), 'camille.laurent');
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
  expect(await screen.findByText('Si un compte correspond, un lien vient d’être envoyé à son adresse e-mail.')).toBeVisible();
  // Never what was typed: the page says the same whatever it is.
  expect(screen.queryByText(/camille\.laurent/)).toBeNull();
  server.use(http.post('/api/auth/forgot-password', () => HttpResponse.json({ code: 'INVALID' }, { status: 422 })));
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
  expect(await screen.findByText('Saisissez votre identifiant ou votre adresse e-mail.')).toBeVisible();
});

describe('help before signing in', () => {
  it('opens without an account, from the sign-in page, and leads back to it', async () => {
    open('/connexion');
    await userEvent.click(await screen.findByRole('link', { name: 'Aide à la connexion' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Aide à la connexion' })).toBeVisible();
    for (const topic of ['Identifiant', 'Mot de passe oublié', 'Compte bloqué', 'Invitation', 'Double authentification', 'Toujours bloqué ?'])
      expect(screen.getByRole('heading', { level: 2, name: topic })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Aide à la connexion' })).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
    await userEvent.click(screen.getByRole('link', { name: 'Retour à la connexion' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Connexion à l’espace Legarec' })).toBeVisible();
  });

  it('opens the page of the applications at /app without signing in, one link away from the sign-in (26/12/2026)', async () => {
    open('/connexion');
    await userEvent.click(await screen.findByRole('link', { name: 'Télécharger l’application' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Applications Legarec' })).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
    await userEvent.click(screen.getByRole('link', { name: 'Retour à la connexion' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Connexion à l’espace Legarec' })).toBeVisible();
  });

  it('is the same page typed by hand, signed in or not', async () => {
    open('/aide-connexion');
    expect(await screen.findByRole('heading', { level: 1, name: 'Aide à la connexion' })).toBeVisible();
  });
});
