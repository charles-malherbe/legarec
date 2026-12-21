import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetAccounting, setBankDemo, setMatching } from '../../mocks/routes/accounting';
import { mockApi, openAs } from '../../testing';

const server = mockApi();
beforeEach(() => {
  resetAccounting();
  // As the firm has it: « Simulé », « Pointage des virements » on « Désactivé », nothing imported.
  setMatching('OFF');
  setBankDemo(true);
});
const inDialog = async () => within(await screen.findByRole('alertdialog'));
const show = async (tab: RegExp) => userEvent.click(screen.getByRole('tab', { name: tab }));

describe('Comptabilité › Banque while the reading is « Simulé » in production (19/12/2026)', () => {
  it('shows examples under a notice, pointed on the screen only', async () => {
    const asked: string[] = [];
    server.events.on('request:start', ({ request }) => {
      const { pathname } = new URL(request.url);
      if (request.method !== 'GET' || pathname.endsWith('/proposals') || pathname === '/api/search') asked.push(pathname);
    });
    openAs('ad', '/comptabilite?onglet=banque');
    expect(await screen.findByText('Démonstration')).toBeVisible();
    expect(screen.getByText('Connectée')).toBeVisible();

    const helio = 'Valider le pointage sur LGR-2026-00151, 2026-118';
    await userEvent.click(screen.getByRole('button', { name: helio }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Valider' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: helio })).toBeNull());
    await show(/^Rapprochement en cours/u);
    expect(await screen.findByText('LGR-2026-00151')).toBeVisible();
    await userEvent.click(screen.getAllByRole('button', { name: 'Annuler' }).at(-1)!);
    await show(/^Propositions/u);
    expect(await screen.findByRole('button', { name: helio })).toBeVisible();

    // A credit without a proposal: only the cases of the examples, never a search among those of the firm.
    await show(/^À associer/u);
    const leroy = within(screen.getByRole('row', { name: /M OU MME LEROY/u }));
    await userEvent.click(leroy.getByRole('combobox'));
    await userEvent.click(await screen.findByRole('option', { name: /Groupe Hélio/u }));
    const dialog = await inDialog();
    expect(dialog.getByText('LGR-2026-00151')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Associer' }));
    await waitFor(() => expect(screen.queryByText('M OU MME LEROY')).toBeNull());
    expect(asked).toEqual([]);
    server.events.removeAllListeners();
  });

  it('reads the account again: one more credit, once; disconnects and connects', async () => {
    openAs('ad', '/comptabilite?onglet=banque');
    await userEvent.click(await screen.findByRole('button', { name: 'Synchroniser maintenant' }));
    expect(await screen.findByText('ATELIERS VERNE')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Synchroniser maintenant' }));
    expect(screen.getAllByText('ATELIERS VERNE')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Déconnecter' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Déconnecter' }));
    expect(await screen.findByRole('button', { name: 'Connecter la banque' })).toBeDisabled();
  });

  it('leaves the import real, offers no export, and counts nothing fictitious at the top', async () => {
    openAs('cl', '/comptabilite?onglet=banque');
    expect(await screen.findByRole('button', { name: 'Importer le relevé' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Exporter le rapprochement' })).toBeNull();
    expect(screen.getByRole('tab', { name: /^Banque/u }).textContent).not.toMatch(/[1-9]/u);
  });

  it('gives way to the operations of the firm', async () => {
    setBankDemo(false);
    openAs('ad', '/comptabilite?onglet=banque');
    expect(await screen.findByText('Connexion à la banque')).toBeVisible();
    expect(screen.queryByText('Démonstration')).toBeNull();
  });
});
