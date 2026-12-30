import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { mockApi, openAs } from '../../testing';

mockApi();
beforeEach(() => resetCases());
const drop = async (text: string) =>
  userEvent.upload(await screen.findByLabelText('Déposez votre fichier CSV'), new File([text], 'notes.csv', { type: 'text/csv' }));

describe('the notes imported from a file (30/12/2026)', () => {
  it('shows every note and the lines in doubt, imports once confirmed, and never twice', async () => {
    openAs('ad', '/debiteurs/import/notes');
    const file =
      'État;Date de la note;Numéro de facture;Note visible du créancier\r\nProposé;03/02/2026;F-2026-0712;Règlement promis pour mars\r\nProposé;03/02/2026;ABSENTE-1;Autre\r\nÀ vérifier;03/02/2026;F-2026-0712;Interne\r\n';
    await drop(file);
    const table = within(await screen.findByRole('table', { name: 'Notes à importer' }));
    expect(table.getByText('Règlement promis pour mars')).toBeVisible();
    expect(table.getByText('03/02/2026')).toBeVisible();
    expect(within(screen.getByRole('list', { name: 'Lignes à vérifier' })).getByText('Ligne 3')).toBeVisible();
    expect(screen.getByText('1 ligne non proposée')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Importer 1 note' }));
    const box = within(await screen.findByRole('alertdialog'));
    expect(box.getByText(/ne se supprime plus/u)).toBeVisible();
    await userEvent.click(box.getByRole('button', { name: 'Importer' }));
    expect(await screen.findByText('1 note importée dans l’historique des dossiers.')).toBeVisible();
    await drop(file);
    expect(await screen.findByRole('button', { name: 'Aucune note à importer' })).toBeDisabled();
    expect(screen.getByText('1 déjà dans l’historique')).toBeVisible();
  });
  it('refuses a file without its columns, and anyone but the Director', async () => {
    const { unmount } = openAs('ad', '/debiteurs/import/notes');
    await drop('Client;Montant\r\nA;1\r\n');
    expect(await screen.findByText(/^Le fichier doit avoir les colonnes/u)).toBeVisible();
    unmount();
    openAs('cl', '/debiteurs/import/notes');
    expect(await screen.findByRole('heading', { name: /accès|refusé/i })).toBeVisible();
  });
});
