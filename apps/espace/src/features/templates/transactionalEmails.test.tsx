import { AUTOMATIC_SENDER, TRANSACTIONAL_EMAILS } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { call, mockApi, openAs } from '../../testing';

const server = mockApi();
const PAGE = '/parametres/modeles?onglet=e-mails-transactionnels';

describe('« E-mails transactionnels » of Paramètres › Modèles (13/12/2026)', () => {
  it('lists each e-mail Legarec sends on its own once, by recipient, read only', async () => {
    const { container } = openAs('cl', PAGE);
    expect(await screen.findByRole('heading', { name: 'Débiteurs', level: 3 })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'E-mails transactionnels' })).toHaveAttribute('aria-selected', 'true');
    for (const name of ['Créanciers', 'Collaborateurs', 'Plusieurs destinataires']) expect(screen.getByRole('heading', { name, level: 3 })).toBeVisible();
    expect(screen.getAllByRole('button', { name: /^Aperçu : / })).toHaveLength(TRANSACTIONAL_EMAILS.length);
    expect(screen.getByText('Objet : Dossier LGR-2026-04812 soldé')).toBeVisible();
    expect(screen.getAllByText('Pas encore envoyé')).toHaveLength(TRANSACTIONAL_EMAILS.filter((item) => !item.sent).length);
    // The sender of all but the message of a colleague, said once.
    const readOnly = screen.getByText('En lecture seule').closest('[role="status"]');
    expect(readOnly?.textContent?.replace(/\s+/gu, ' ')).toContain(`ils partent de « ${AUTOMATIC_SENDER} » et n’acceptent pas de réponse.`);
    expect(screen.getByText(/^De : La boîte e-mail OVH du collaborateur/)).toBeVisible();
    // Nothing to add, import or hide here, even for whoever edits the templates.
    expect(screen.queryByRole('button', { name: '+ Ajouter un modèle' })).toBeNull();
    expect(screen.queryByRole('link', { name: /^(Modifier|Ouvrir) : / })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows an e-mail as it leaves, in a sandboxed frame, with the demonstration only', async () => {
    openAs('hb', PAGE);
    const show = await screen.findByRole('button', { name: 'Aperçu : Dossier soldé' });
    await userEvent.click(show);
    expect(show).toHaveAttribute('aria-expanded', 'true');
    const preview = screen.getByRole('region', { name: 'Aperçu : Dossier soldé' });
    expect(within(preview).getByText(AUTOMATIC_SENDER)).toBeVisible();
    expect(within(preview).getByText('Adresse principale du dossier')).toBeVisible();
    expect(within(preview).getByText('L’attestation de solde (PDF)')).toBeVisible();
    const frame = await within(preview).findByTitle('E-mail « Dossier soldé », avec les données de démonstration');
    expect(frame).toHaveAttribute('sandbox', '');
    const document = frame.getAttribute('srcdoc') ?? '';
    // The doctype first, then the policy of the frame: no script, images of the firm's media only.
    expect(document.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(document).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https://media.legarec.fr">`,
    );
    // The case of the demonstration, never a real one.
    expect(document).toContain('<strong>LGR-2026-04812</strong>, ouvert pour le compte de <strong>Matériaux Delta</strong>');
    expect(document).not.toMatch(/<script/iu);
    await userEvent.click(show);
    expect(screen.queryByRole('region', { name: 'Aperçu : Dossier soldé' })).toBeNull();
  });

  it('says where the reminders by e-mail are, instead of listing them twice', async () => {
    openAs('ad', PAGE);
    await userEvent.click(await screen.findByRole('button', { name: 'Voir dans Recouvrement' }));
    expect(screen.getByRole('tab', { name: 'Recouvrement' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('button', { name: 'Afficher : Relance e-mail niveau 1' })).toBeVisible();
    expect((await call('ad', '/transactional-emails/reminder-1/preview')).status).toBe(404);
  });

  it('opens the tab from the list of templates, and offers to add a template again elsewhere', async () => {
    openAs('cl', '/parametres/modeles');
    await userEvent.click(await screen.findByRole('tab', { name: 'E-mails transactionnels' }));
    expect(await screen.findByRole('heading', { name: 'Collaborateurs', level: 3 })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Tous' }));
    expect(await screen.findByRole('button', { name: '+ Ajouter un modèle' })).toBeVisible();
  });

  it('asks for the values of the firm when they cannot render the e-mails', async () => {
    server.use(http.get('/api/transactional-emails', () => HttpResponse.json({ code: 'FIRM_INCOMPLETE' }, { status: 409 })));
    openAs('cl', PAGE);
    expect(await screen.findByText('Valeurs du cabinet à compléter')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ouvrir Paramètres › Cabinet' })).toHaveAttribute('href', '/parametres/cabinet');
  });

  it('is read by the whole team, never by a creditor nor by nobody', async () => {
    for (const account of ['ad', 'cl', 'hb', 'dev']) expect((await call(account, '/transactional-emails')).status).toBe(200);
    expect((await call('none', '/transactional-emails')).status).toBe(401);
  });
});
