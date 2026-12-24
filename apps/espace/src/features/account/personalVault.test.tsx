import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { App } from '../../app/App';
import { auditEntries, resetAudit } from '../../mocks/audit';
import { handlers } from '../../mocks/handlers';
import { resetPersonalVaults } from '../../mocks/routes/personalVault';
import { setAccount, state } from '../../mocks/state';
import { HIDDEN_AFTER_MS } from './PersonalVault';

const server = setupServer(...handlers);
beforeAll(() => server.listen());
beforeEach(() => {
  resetPersonalVaults();
  resetAudit();
  state.provedAt = Date.now();
});
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  setAccount('none');
});
afterAll(() => server.close());

const open = async (account = 'cl') => {
  setAccount(account);
  const view = render(
    <MemoryRouter initialEntries={['/compte?onglet=coffre']}>
      <App />
    </MemoryRouter>,
  );
  await screen.findByRole('button', { name: 'Ajouter un accès' }, { timeout: 5000 });
  return view;
};
const window_ = () => screen.findByRole('dialog');

describe('Mon compte › Coffre', () => {
  it.each(['cl', 'ad', 'dev'])('lists the sites of whoever is signed in, without any password (%s)', async (account) => {
    const { container } = await open(account);
    expect(screen.getByRole('tab', { name: 'Coffre' })).toHaveAttribute('aria-selected', 'true');
    const link = await screen.findByRole('link', { name: 'Ouvrir annonces.exemple.fr dans un nouvel onglet' });
    expect(link).toHaveAttribute('href', 'https://annonces.exemple.fr');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(container.innerHTML).not.toContain('exemple-fictif');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds a site typed without its beginning, with a drawn password', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un accès' }));
    const form = within(await window_());
    await userEvent.click(form.getByRole('button', { name: 'Enregistrer' }));
    expect(form.getByText('Donnez un nom, par exemple celui du site.')).toBeVisible();
    expect(form.getByText('Saisissez le mot de passe.')).toBeVisible();
    await userEvent.type(form.getByLabelText(/^Nom/), 'Greffe');
    await userEvent.type(form.getByLabelText(/^Adresse du site/), 'www.greffe.exemple.fr');
    await userEvent.type(form.getByLabelText(/^Identifiant/), 'cabinet');
    await userEvent.click(form.getByRole('button', { name: 'Générer un mot de passe' }));
    expect((form.getByLabelText(/^Mot de passe/) as HTMLInputElement).value).toHaveLength(20);
    await userEvent.click(form.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('link', { name: 'Ouvrir greffe.exemple.fr dans un nouvel onglet' })).toHaveAttribute(
      'href',
      'https://www.greffe.exemple.fr',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('refuses an address that is not one of the web', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un accès' }));
    const form = within(await window_());
    await userEvent.type(form.getByLabelText(/^Adresse du site/), 'javascript:alert(1)');
    await userEvent.click(form.getByRole('button', { name: 'Enregistrer' }));
    expect(form.getByText(/Cette adresse n’est pas valide/)).toBeVisible();
  });

  it('shows one password at a time, hidden at first and again after a while, and notes it without the site', async () => {
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Voir le mot de passe de Registre des sociétés' }));
    const dialog = await window_();
    const field = within(dialog).getByLabelText('Mot de passe');
    expect(field).toHaveAttribute('type', 'password');
    expect(within(dialog).getByLabelText('Note')).toHaveValue('Compte du cabinet, facturé au trimestre.');
    expect(await axeViolations(dialog)).toEqual([]);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(within(dialog).getByRole('button', { name: 'Afficher le mot de passe' }));
    expect(field).toHaveAttribute('type', 'text');
    act(() => void vi.advanceTimersByTime(HIDDEN_AFTER_MS));
    expect(field).toHaveAttribute('type', 'password');
    expect(auditEntries()[0]!.what).toBe('Mot de passe ouvert dans son coffre personnel');
  });

  it('copies the password without showing it', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(await screen.findByRole('button', { name: 'Voir le mot de passe de Annonces légales' }));
    await user.click(within(await window_()).getByRole('button', { name: 'Copier le mot de passe' }));
    expect(await screen.findByText('Mot de passe copié.')).toBeVisible();
    expect(await navigator.clipboard.readText()).toBe('exemple-fictif-1');
  });

  it('asks who one is when the last proof is old, and opens nothing if it is not given', async () => {
    await open();
    state.provedAt = 0;
    await userEvent.click(await screen.findByRole('button', { name: 'Voir le mot de passe de Annonces légales' }));
    const proof = await screen.findByRole('alertdialog');
    expect(proof).toHaveTextContent('Ouvrir un mot de passe du coffre');
    await userEvent.click(within(proof).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(auditEntries()).toEqual([]);
  });

  it('changes an entry from what it holds, and removes one after a confirmation', async () => {
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Annonces légales' }));
    const form = within(await window_());
    expect(form.getByLabelText(/^Mot de passe/)).toHaveValue('exemple-fictif-1');
    await userEvent.clear(form.getByLabelText(/^Nom/));
    await userEvent.type(form.getByLabelText(/^Nom/), 'Journal officiel');
    await userEvent.click(form.getByRole('button', { name: 'Enregistrer' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Supprimer Journal officiel' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(screen.queryByText('Journal officiel')).toBeNull());
    expect(screen.getByText('Registre des sociétés')).toBeVisible();
  });

  it('finds a site by its name, accents aside', async () => {
    await open();
    await userEvent.type(await screen.findByLabelText('Rechercher dans le coffre'), 'societes');
    expect(screen.getByText('Registre des sociétés')).toBeVisible();
    expect(screen.queryByText('Annonces légales')).toBeNull();
  });
});
