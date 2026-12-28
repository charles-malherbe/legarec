import { App } from '@legarec/espace/src/app/App';
import { HostContext } from '@legarec/espace/src/app/host';
import { setAccount } from '@legarec/espace/src/mocks/state';
import { mockApi } from '@legarec/espace/src/testing';
import { AffichageCompact } from '@legarec/ui';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../packages/ui/src/testing';
import { AccountWindow } from '../account/AccountWindow';
import { DebtorsWindow } from '../debtors/DebtorsWindow';
import { DesktopFrame } from '../frame/DesktopFrame';
import { forgetNative } from '../testing/native';

vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
vi.mock('@tauri-apps/api/webviewWindow', async () => {
  const { windowOf } = await import('../testing/native');
  const main = windowOf('main');
  return { getCurrentWebviewWindow: () => main };
});
mockApi();
afterEach(forgetNative);

const open = (path: string, account = 'ad') => {
  setAccount(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HostContext value={{ Frame: DesktopFrame, Debtors: DebtorsWindow, Account: AccountWindow, quiet: true }}>
        <AffichageCompact value>
          <App />
        </AffichageCompact>
      </HostContext>
    </MemoryRouter>,
  ).container;
};
/** The window has one search field, in its title bar (28/12/2026): typed there, the words are kept for the page shown. */
const filterPage = async (words: string, offer: RegExp) => {
  await userEvent.click(screen.getByRole('button', { name: /Rechercher dans Legarec/u }));
  await userEvent.type(screen.getByRole('combobox', { name: 'Rechercher dans Legarec' }), words);
  await userEvent.click(await screen.findByRole('option', { name: offer }));
};
const column = async (name: string) => within(await screen.findByRole('navigation', { name }, { timeout: 5000 }));

describe('the sections of a page beside it, in the application', () => {
  it('goes from one setting to another without coming back to the list', async () => {
    const container = open('/parametres');
    const nav = await column('Paramètres du cabinet');
    // After the two families, the sections.
    const links = nav.getAllByRole('link').slice(2);
    expect(links[0]).toHaveAttribute('aria-current', 'page');
    const [, first, second] = links;
    await userEvent.click(first!);
    expect(first).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('heading', { level: 1, name: first!.title })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Tous les paramètres/u })).toBeNull();
    await userEvent.click(second!);
    expect(second).toHaveAttribute('aria-current', 'page');
    expect(first).not.toHaveAttribute('aria-current');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('finds a setting from the column, and leads to the technical ones', async () => {
    open('/parametres');
    const nav = await column('Paramètres du cabinet');
    const before = nav.getAllByRole('link').length;
    // No field of its own in the column: the search of the window filters the sections.
    expect(nav.queryByRole('searchbox')).toBeNull();
    await filterPage('logo', /Filtrer les paramètres : « logo »/u);
    expect(nav.getAllByRole('link').length).toBeLessThan(before);
    expect(nav.getByText('logo')).toBeVisible();
    await userEvent.click(nav.getByRole('button', { name: 'Effacer la recherche' }));
    expect(nav.getAllByRole('link')).toHaveLength(before);
    // The two families are a switch at the head of the column (28/12/2026), not one more section after the last one.
    const families = within(nav.getByRole('group', { name: 'Famille de paramètres' }));
    expect(families.getByRole('link', { name: 'Cabinet' })).toHaveAttribute('aria-current', 'true');
    expect(families.getByRole('link', { name: 'Technique' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('heading', { level: 1, name: 'Paramètres du cabinet' })).toBeVisible();
    await userEvent.click(families.getByRole('link', { name: 'Technique' }));
    const technical = within(await screen.findByRole('navigation', { name: 'Paramètres techniques' }));
    expect(within(technical.getByRole('group', { name: 'Famille de paramètres' })).getByRole('link', { name: 'Technique' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Paramètres techniques' })).toBeVisible();
    expect(technical.queryByRole('link', { name: 'Paramètres du cabinet' })).toBeNull();
  });

  it('says where the other half of a subject set on both sides is', async () => {
    open('/parametres/sms');
    await column('Paramètres du cabinet');
    const link = await screen.findByRole('link', { name: 'SMS, côté technique' });
    expect(screen.getByText(/Le mode des envois est un réglage technique/u)).toBeVisible();
    await userEvent.click(link);
    await column('Paramètres techniques');
    expect(await screen.findByRole('link', { name: 'SMS, côté cabinet' })).toHaveAttribute('href', '/parametres/sms');
  });

  it('shows one family only to who cannot open the technical settings', async () => {
    open('/parametres', 'cl');
    const nav = await column('Paramètres du cabinet');
    expect(nav.queryByRole('group', { name: 'Famille de paramètres' })).toBeNull();
    expect(nav.queryByRole('link', { name: /Technique/u })).toBeNull();
  });

  it('keeps the sections of the account beside it', async () => {
    const container = open('/compte');
    const nav = await column('Sections du compte');
    expect(nav.getByRole('button', { name: 'Profil' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(nav.getByRole('button', { name: 'Préférences' }));
    expect(nav.getByRole('button', { name: 'Préférences' })).toHaveAttribute('aria-current', 'page');
    expect(nav.getByRole('button', { name: 'Profil' })).not.toHaveAttribute('aria-current');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('reads the help with its themes beside the article', async () => {
    const container = open('/aide');
    const nav = await column('Thèmes de l’aide');
    await userEvent.click(nav.getByRole('link', { name: 'Facturation' }));
    const list = await screen.findByRole('heading', { level: 2, name: 'Facturation' });
    expect(list).toBeVisible();
    expect(nav.queryByRole('searchbox')).toBeNull();
    await filterPage('zzzz', /Chercher dans tous les articles : « zzzz »/u);
    expect(await screen.findByText('Aucun article ne correspond')).toBeVisible();
    // What was looked for goes with the request.
    await userEvent.click(screen.getByRole('button', { name: 'Contacter le support' }));
    expect(await screen.findByLabelText('Message')).toHaveValue('Je n’ai pas trouvé d’article sur « zzzz ».\n\n');
    expect(nav.getByRole('link', { name: 'Contacter le support' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Envoyer la demande' })).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens an article under its theme', async () => {
    open('/aide/decouvrir-legarec');
    const nav = await column('Thèmes de l’aide');
    expect(nav.getByRole('link', { name: 'Prise en main' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1, name: 'Découvrir Legarec en 10 minutes' })).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Fil de l’aide' })).toBeNull();
  });

  it('sorts the notifications by kind from the column', async () => {
    const container = open('/notifications');
    const nav = await column('Catégories');
    const all = nav.getByRole('button', { name: /^Toutes/u });
    expect(all).toHaveAttribute('aria-current', 'page');
    const before = (await screen.findAllByRole('button', { name: /^Marquer comme (non )?lue/u })).length;
    await userEvent.click(nav.getByRole('button', { name: /^Paiements/u }));
    expect(all).not.toHaveAttribute('aria-current');
    expect(screen.getAllByRole('button', { name: /^Marquer comme (non )?lue/u }).length).toBeLessThan(before);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has one search field for the whole window: a list is filtered from the title bar (28/12/2026)', async () => {
    open('/debiteurs', 'cl');
    const bar = within(await screen.findByRole('toolbar', { name: 'Filtrer les débiteurs' }, { timeout: 5000 }));
    await screen.findByRole('link', { name: 'Bâtiplus SAS' });
    expect(bar.queryByRole('searchbox')).toBeNull();
    const before = screen.getAllByRole('row').length;
    await filterPage('bati', /Filtrer les débiteurs : « bati »/u);
    // The words are kept for the page, said in its bar with a cross that forgets them.
    expect(await bar.findByText('bati')).toBeVisible();
    await vi.waitFor(() => expect(screen.getAllByRole('row').length).toBeLessThan(before));
    expect(screen.getByRole('link', { name: 'Bâtiplus SAS' })).toBeVisible();
    await userEvent.click(bar.getByRole('button', { name: 'Effacer la recherche' }));
    await vi.waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(before));
    expect(bar.queryByText('bati')).toBeNull();
  });
});
