import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetEnrichment } from '../../mocks/routes/enrichment';
import { mockApi, openAs } from '../../testing';

const server = mockApi();
beforeEach(resetEnrichment);
const csv = (text: string) => new File([text], 'clients.csv', { type: 'text/csv' });
async function drop(file: File) {
  await screen.findByRole('button', { name: 'Compléter le fichier' });
  await userEvent.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, file);
  await userEvent.click(screen.getByRole('button', { name: 'Compléter le fichier' }));
}

describe('Enrichissement (19/12/2026)', () => {
  it('sends a file, says the columns recognised, and follows its progress', async () => {
    openAs('ad', '/enrichissement');
    expect(await screen.findByRole('heading', { name: 'Enrichissement', level: 1 })).toBeVisible();
    await drop(csv('Société;Ville\nMatériaux Delta;Lyon\nGroupe Helio;Paris\n'));
    expect(await screen.findByText('Fichier reçu : 2 lignes. Colonnes reconnues : Société (Société).')).toBeVisible();
    expect(await screen.findByText(/^En cours : 0 sur 2 lignes$/u)).toBeVisible();
  });

  it('says why a file is refused, and keeps it', async () => {
    openAs('cl', '/enrichissement');
    await drop(csv('couleur\nbleu\n'));
    expect(await screen.findByText(/^Aucune colonne utile reconnue/u)).toBeVisible();
    expect(screen.getByText('clients.csv')).toBeVisible();
  });

  it('erases a file after a confirmation', async () => {
    openAs('ad', '/enrichissement');
    await userEvent.click(await screen.findByRole('button', { name: /^Supprimer le fichier du/u }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText('42 lignes')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(screen.getByText('Aucun fichier envoyé')).toBeVisible());
  });

  it('takes no file while the service is not connected', async () => {
    server.use(http.get('/api/enrichment/jobs', () => HttpResponse.json({ connected: false, jobs: [] })));
    openAs('ad', '/enrichissement');
    expect(await screen.findByText('Service non relié')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Compléter le fichier' })).toBeNull();
  });

  it('is out of the menu, and found by the search (22/12/2026)', async () => {
    openAs('ad', '/debiteurs');
    const nav = await screen.findByRole('navigation', { name: 'Navigation principale' });
    expect(within(nav).queryByRole('link', { name: /Enrichissement/ })).toBeNull();
    await userEvent.keyboard('/');
    await userEvent.type(await screen.findByPlaceholderText('Débiteur, SIRET, SIREN, facture…'), 'enrichissement');
    await userEvent.click(await screen.findByRole('option', { name: /^Enrichissement/ }));
    expect(await screen.findByRole('heading', { name: 'Enrichissement', level: 1 })).toBeVisible();
  });

  it('is refused to a claims officer and to the Developer', async () => {
    openAs('hb', '/enrichissement');
    expect(await screen.findByRole('heading', { name: 'Accès réservé' })).toBeVisible();
  });
});
