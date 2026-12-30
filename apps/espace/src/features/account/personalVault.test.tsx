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
import { CLOSED_AFTER_MS, HIDDEN_AFTER_MS } from './PersonalVault';

const server = setupServer(...handlers);
beforeAll(() => server.listen());
beforeEach(() => {
  resetPersonalVaults();
  resetAudit();
  state.provedAt = Date.now();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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
  await screen.findByRole('button', { name: 'Ajouter au coffre' }, { timeout: 5000 });
  return view;
};
const see = async (name: string) => {
  await userEvent.click(await screen.findByRole('button', { name: `Voir ${name}` }));
  await screen.findByRole('button', { name: `Fermer ${name}` });
};

describe('Mon compte › Coffre', () => {
  it.each(['cl', 'ad', 'dev'])('lists what whoever is signed in keeps, without any secret (%s)', async (account) => {
    const { container } = await open(account);
    expect(screen.getByRole('tab', { name: 'Coffre' })).toHaveAttribute('aria-selected', 'true');
    const link = await screen.findByRole('link', { name: 'Ouvrir annonces.exemple.fr dans un nouvel onglet' });
    expect(link).toHaveAttribute('href', 'https://annonces.exemple.fr');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(container.innerHTML).not.toMatch(/fictif/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds a site typed without its beginning, with a drawn password, on the page itself', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter au coffre' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText('Donnez un nom, par exemple celui du site.')).toBeVisible();
    expect(screen.getByText('Saisissez le mot de passe.')).toBeVisible();
    await userEvent.type(screen.getByLabelText(/^Nom/), 'Greffe');
    await userEvent.type(screen.getByLabelText(/^Adresse du site/), 'www.greffe.exemple.fr');
    await userEvent.type(screen.getByLabelText(/^Identifiant/), 'cabinet');
    await userEvent.click(screen.getByRole('button', { name: 'Générer un mot de passe' }));
    expect((screen.getByLabelText(/^Mot de passe/) as HTMLInputElement).value).toHaveLength(20);
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('link', { name: 'Ouvrir greffe.exemple.fr dans un nouvel onglet' })).toHaveAttribute(
      'href',
      'https://www.greffe.exemple.fr',
    );
  });

  it('keeps a note, which asks for its text alone, and drops what was typed before', async () => {
    const { container } = await open();
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter au coffre' }));
    await userEvent.type(screen.getByLabelText(/^Identifiant/), 'oublie');
    await userEvent.click(screen.getByRole('radio', { name: /Note importante/ }));
    expect(screen.queryByLabelText(/^Mot de passe/)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(screen.getByLabelText(/^Nom/), 'Alarme');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText('Écrivez la note.')).toBeVisible();
    await userEvent.type(screen.getByLabelText(/^Note/), 'Prévenir le gardien');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await see('Alarme');
    expect(screen.getByLabelText('Note')).toHaveValue('Prévenir le gardien');
    expect(screen.queryByLabelText('Mot de passe')).toBeNull();
    expect(screen.queryByText('oublie')).toBeNull();
  });

  it('refuses an address that is not one of the web', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter au coffre' }));
    await userEvent.type(screen.getByLabelText(/^Adresse du site/), 'javascript:alert(1)');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText(/Cette adresse n’est pas valide/)).toBeVisible();
  });

  it('opens one line at a time, hidden at first and again after a while, closed by itself, and notes it without the site', async () => {
    const { container } = await open();
    await see('Annonces légales');
    await see('Registre des sociétés');
    expect(screen.getByRole('button', { name: 'Voir Annonces légales' })).toBeVisible();
    const field = screen.getByLabelText('Mot de passe');
    expect(field).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Note')).toHaveValue('Compte du cabinet, facturé au trimestre.');
    expect(await axeViolations(container)).toEqual([]);
    expect(auditEntries()[0]!.what).toBe('Élément ouvert dans son coffre personnel');
    await userEvent.click(screen.getByRole('button', { name: 'Fermer Registre des sociétés' }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole('button', { name: 'Voir Registre des sociétés' }));
    const again = await screen.findByLabelText('Mot de passe');
    await user.click(screen.getByRole('button', { name: 'Afficher : Mot de passe' }));
    expect(again).toHaveAttribute('type', 'text');
    act(() => void vi.advanceTimersByTime(HIDDEN_AFTER_MS));
    expect(again).toHaveAttribute('type', 'password');
    act(() => void vi.advanceTimersByTime(CLOSED_AFTER_MS));
    expect(screen.queryByLabelText('Mot de passe')).toBeNull();
  });

  it('copies a password or a code from the list, without showing it', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(await screen.findByRole('button', { name: 'Copier : Mot de passe de Annonces légales' }));
    expect(await screen.findByText('Mot de passe copié.')).toBeVisible();
    expect(await navigator.clipboard.readText()).toBe('exemple-fictif-1');
    expect(screen.queryByLabelText('Mot de passe')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Copier : Code de Wi-Fi de la salle de réunion' }));
    expect(await screen.findByText('Code copié.')).toBeVisible();
    expect(await navigator.clipboard.readText()).toBe('code-fictif-3');
  });

  it('gives the code of the moment for a site that asks one, from the list or in the open line', async () => {
    const user = userEvent.setup();
    const { container } = await open();
    expect(screen.queryByRole('button', { name: 'Copier : Code 2FA de Annonces légales' })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Copier : Code 2FA de Registre des sociétés' }));
    expect(await screen.findByText('Code copié.')).toBeVisible();
    expect(await navigator.clipboard.readText()).toMatch(/^\d{6}$/u);
    await see('Registre des sociétés');
    await waitFor(() => expect((screen.getByLabelText('Code de double authentification') as HTMLInputElement).value).toMatch(/^\d{3} \d{3}$/u));
    expect(container.innerHTML).not.toContain('GEZD');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('takes the key a site gives, shows the code to copy there, and refuses the code itself', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter au coffre' }));
    await userEvent.type(screen.getByLabelText(/^Nom/), 'Greffe');
    await userEvent.type(screen.getByLabelText(/^Mot de passe/), 'exemple-fictif-9');
    const key = screen.getByLabelText(/^Clé de double authentification/);
    await userEvent.type(key, '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText(/Cette clé n’est pas valide/)).toBeVisible();
    expect(screen.queryByLabelText('Code à recopier sur le site')).toBeNull();
    await userEvent.clear(key);
    await userEvent.type(key, 'gezd gnbv gy3t qojq');
    await waitFor(() => expect((screen.getByLabelText('Code à recopier sur le site') as HTMLInputElement).value).toMatch(/^\d{3} \d{3}$/u));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('button', { name: 'Copier : Code 2FA de Greffe' })).toBeVisible();
  });

  it('opens the line when the browser refuses the copy', async () => {
    const user = userEvent.setup();
    await open();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('refused'));
    await user.click(await screen.findByRole('button', { name: 'Copier : Mot de passe de Annonces légales' }));
    expect(await screen.findByLabelText('Mot de passe')).toHaveValue('exemple-fictif-1');
  });

  it('asks who one is when the last proof is old, and opens nothing if it is not given', async () => {
    await open();
    state.provedAt = 0;
    await userEvent.click(await screen.findByRole('button', { name: 'Voir Annonces légales' }));
    const proof = await screen.findByRole('alertdialog');
    expect(proof).toHaveTextContent('Ouvrir un élément du coffre');
    await userEvent.click(within(proof).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByLabelText('Mot de passe')).toBeNull();
    expect(auditEntries()).toEqual([]);
  });

  it('changes an entry from what it holds, and removes one after a confirmation', async () => {
    await open();
    await see('Annonces légales');
    await userEvent.click(screen.getByRole('button', { name: 'Modifier Annonces légales' }));
    expect(screen.getByLabelText(/^Mot de passe/)).toHaveValue('exemple-fictif-1');
    await userEvent.clear(screen.getByLabelText(/^Nom/));
    await userEvent.type(screen.getByLabelText(/^Nom/), 'Journal officiel');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await see('Journal officiel');
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer Journal officiel' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(screen.queryByText('Journal officiel')).toBeNull());
    expect(screen.getByText('Registre des sociétés')).toBeVisible();
  });

  it('finds an entry by its name, accents aside, and by its kind', async () => {
    await open();
    await userEvent.type(await screen.findByLabelText('Rechercher dans le coffre'), 'societes');
    expect(screen.getByText('Registre des sociétés')).toBeVisible();
    expect(screen.queryByText('Annonces légales')).toBeNull();
    await userEvent.clear(screen.getByLabelText('Rechercher dans le coffre'));
    await userEvent.click(screen.getByRole('tab', { name: /^Notes/ }));
    expect(screen.getByText('Codes de secours')).toBeVisible();
    expect(screen.queryByText('Registre des sociétés')).toBeNull();
  });
});
