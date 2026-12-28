import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetSettings } from '../../mocks/routes/settings';
import { resetSteering } from '../../mocks/routes/steering';
import { mockApi, openAs } from '../../testing';
import { letterWords } from './letterWords';

mockApi();
beforeEach(() => {
  resetSteering();
  resetSettings();
});
const openSheet = async (account: string) => {
  openAs(account, '/facturation');
  const types = await screen.findByRole('radiogroup', { name: 'Type de document' });
  await userEvent.click(within(types).getByRole('radio', { name: /^Attestation de solde/u }));
  return types;
};

describe('« Attestation de solde » on its own sheet of Facturation (28/12/2026)', () => {
  it('is offered after the four documents and writes the letter of the settled case', async () => {
    // The manager, who bills under the administrative delegation and writes the letters of the cases.
    const types = await openSheet('cl');
    expect(
      within(types)
        .getAllByRole('radio')
        .map((item) => item.querySelector('strong')?.textContent),
    ).toEqual(['Facture', 'Devis', 'Contrat', 'Avoir', 'Attestation de solde']);
    const sheet = await screen.findByRole('region', { name: 'Attestation de solde à remplir' });
    // The only settled case is chosen at once; no sheet of an invoice stays under it.
    expect(await within(sheet).findByRole('combobox', { name: 'Choisir le dossier soldé' })).toHaveValue('Imprimerie Castel');
    expect(screen.queryByRole('button', { name: /^Émettre/u })).toBeNull();
    // The words are those of the letter itself: its subject, its text, what was received.
    await waitFor(() => expect(sheet).toHaveTextContent(/a réglé l’intégralité des sommes dues au titre des factures L-2026-0102/u), { timeout: 5_000 });
    expect(sheet).toHaveTextContent('Attestation de solde de votre dossier LGR-2026-00119');
    const table = within(sheet).getByRole('table', { name: 'Détail des règlements reçus' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('Chèque')).toBeInTheDocument();
    const figures = within(sheet).getByLabelText('Règlement du dossier');
    expect(figures).toHaveTextContent(/Montant total réglé4\s380\.00\s€/u);
    expect(figures).toHaveTextContent(/Reste dû0\.00\s€/u);
    // « Voir le document » shows the very page.
    const see = screen.getByRole('button', { name: 'Voir le document' });
    await waitFor(() => expect(see).toBeEnabled());
    await userEvent.click(see);
    const frame = within(screen.getByRole('dialog')).getByTitle<HTMLIFrameElement>('Attestation de solde LGR-2026-00119');
    expect(letterWords(frame.srcdoc).recipient[0]).toBe('Imprimerie Castel');
  });

  it('offers only settled cases, and never a registered letter', async () => {
    await openSheet('cl');
    const field = await screen.findByRole('combobox', { name: 'Choisir le dossier soldé' });
    await userEvent.click(field);
    const offered = (await within(await screen.findByRole('listbox')).findAllByRole('option')).map((item) => item.textContent);
    expect(offered).toHaveLength(1);
    expect(offered[0]).toContain('Imprimerie Castel');
    // A case with a balance is found by « Rédiger un courrier », never here.
    await userEvent.clear(field);
    await userEvent.type(field, 'Bâtiplus');
    expect((await screen.findAllByText('Aucun dossier soldé ne correspond.', undefined, { timeout: 5_000 })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('option', { name: /Bâtiplus/u })).toBeNull();
    await userEvent.keyboard('{Escape}');
    const sending = screen.getByLabelText('Envoi');
    expect(
      within(sending)
        .getAllByRole('option')
        .map((item) => item.textContent),
    ).toEqual(['E-mail avec PDF joint', 'Courrier simple (MySendingBox)', 'Télécharger seulement']);
  });

  it('sends it after a confirmation that says what leaves, and generates it alone as well', async () => {
    await openSheet('cl');
    const send = await screen.findByRole('button', { name: 'Générer et envoyer' });
    await waitFor(() => expect(send).toBeEnabled(), { timeout: 5_000 });
    await userEvent.click(send);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Envoyer ce document à Imprimerie Castel ?');
    expect(dialog).toHaveTextContent('E-mail avec PDF joint');
    expect(dialog).toHaveTextContent('LGR-2026-00119');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText('Document généré et envoyé à Imprimerie Castel.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir dans la bibliothèque' })).toHaveAttribute('href', '/documents');
    // « Télécharger seulement »: one button, and nothing is said to leave.
    await userEvent.selectOptions(screen.getByLabelText('Envoi'), 'Télécharger seulement');
    expect(screen.queryByRole('button', { name: 'Générer et envoyer' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }));
    const second = await screen.findByRole('alertdialog');
    expect(second).toHaveTextContent('Rien n’est envoyé');
    await userEvent.click(within(second).getByRole('button', { name: 'Générer' }));
    expect(await screen.findByText('Document généré, sans envoi.')).toBeInTheDocument();
  });

  it('says so when one acts on no case, as « Rédiger un courrier » does', async () => {
    // The Director of the demonstration reads every case and has none of his own.
    await openSheet('ad');
    expect(await screen.findByText('Aucun dossier à traiter')).toBeInTheDocument();
    expect(screen.getByText('L’attestation de solde s’écrit depuis les dossiers qui vous sont attribués.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Générer/u })).toBeNull();
  });
});
