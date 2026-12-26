import { AUTOMATIC_SENDER, FIRM_ONLY_EMAILS, SECURITY_EMAILS, TRANSACTIONAL_EMAILS } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetTransactionalEmails } from '../../mocks/routes/transactionalEmails';
import { call, mockApi, openAs } from '../../testing';

const server = mockApi();
afterEach(() => resetTransactionalEmails());
const PAGE = '/parametres/modeles?onglet=e-mails-transactionnels';
const inDialog = async () => within(await screen.findByRole('alertdialog'));

describe('« E-mails transactionnels » of Paramètres › Modèles (13/12/2026)', () => {
  it('lists each e-mail Legarec sends on its own once, by recipient, those of security kept as in the kit', async () => {
    const { container } = openAs('cl', PAGE);
    expect(await screen.findByRole('heading', { name: 'Débiteurs', level: 3 })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'E-mails transactionnels' })).toHaveAttribute('aria-selected', 'true');
    for (const name of ['Créanciers', 'Collaborateurs', 'Plusieurs destinataires']) expect(screen.getByRole('heading', { name, level: 3 })).toBeVisible();
    expect(screen.getAllByRole('button', { name: /^Aperçu : / })).toHaveLength(TRANSACTIONAL_EMAILS.length);
    expect(screen.getByText('Objet : Dossier LGR-2026-04812 soldé')).toBeVisible();
    expect(screen.getAllByText('Pas encore envoyé')).toHaveLength(TRANSACTIONAL_EMAILS.filter((item) => !item.sent).length);
    // The sender of all but the message of a colleague, said once.
    const said = screen.getByText('Modifiables, sauf les e-mails de sécurité').closest('[role="status"]');
    expect(said?.textContent?.replace(/\s+/gu, ' ')).toContain(`ils partent de « ${AUTOMATIC_SENDER} » et n’acceptent pas de réponse.`);
    expect(screen.getByText(/^De : La boîte e-mail OVH du collaborateur/)).toBeVisible();
    // Nothing to add or hide here; each e-mail but those of security opens its page (lot H3).
    expect(screen.queryByRole('button', { name: 'Ajouter un modèle' })).toBeNull();
    expect(screen.getAllByRole('link', { name: /^Modifier : / })).toHaveLength(TRANSACTIONAL_EMAILS.length - SECURITY_EMAILS.length - FIRM_ONLY_EMAILS.length);
    expect(screen.getAllByText('Sécurité : texte du kit')).toHaveLength(SECURITY_EMAILS.length);
    // « Rappel avant échéance », the firm's template sent by nothing yet (question 466): shown, not changed here.
    expect(screen.getAllByText('Modèle du cabinet')).toHaveLength(FIRM_ONLY_EMAILS.length);
    expect(screen.queryByRole('link', { name: 'Modifier : Rappel avant échéance' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Modifier : Réinitialisation du mot de passe (collaborateur)' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Modifier : Dossier soldé' })).toHaveAttribute('href', '/parametres/modeles/e-mails/case-closed');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows an e-mail as it leaves, in a sandboxed frame, with the demonstration only', async () => {
    openAs('hb', PAGE);
    const show = await screen.findByRole('button', { name: 'Aperçu : Dossier soldé' });
    await userEvent.click(show);
    // In a window over the list (18/12/2026).
    const window = screen.getByRole('dialog', { name: 'Aperçu : Dossier soldé' });
    const preview = within(window).getByRole('region', { name: 'Aperçu : Dossier soldé' });
    expect(within(preview).getByText(AUTOMATIC_SENDER)).toBeVisible();
    expect(within(preview).getByText('Adresse principale du dossier')).toBeVisible();
    expect(within(preview).getByText('L’attestation de solde (PDF)')).toBeVisible();
    const frame = await within(preview).findByTitle('E-mail « Dossier soldé », avec les données de démonstration');
    expect(frame).toHaveAttribute('sandbox', '');
    const document = frame.getAttribute('srcdoc') ?? '';
    // The doctype first, then the policy of the frame: no script, images of the firm's media only.
    expect(document.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(document).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https://media.legarec.fr; font-src https://media.legarec.fr">`,
    );
    // The case of the demonstration, never a real one.
    expect(document).toContain('<strong>LGR-2026-04812</strong>, ouvert pour le compte de <strong>Matériaux Delta</strong>');
    expect(document).not.toMatch(/<script/iu);
    await userEvent.click(within(window).getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('dialog', { name: 'Aperçu : Dossier soldé' })).toBeNull();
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
    expect(await screen.findByRole('button', { name: 'Ajouter un modèle' })).toBeVisible();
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

  it('opens an e-mail for whoever reads it, without changing it', async () => {
    openAs('hb', PAGE);
    await userEvent.click(await screen.findByRole('link', { name: 'Ouvrir : Dossier soldé' }));
    expect(await screen.findByRole('heading', { name: 'Dossier soldé', level: 1 })).toBeVisible();
    expect(screen.getByText('Modèle du kit en service')).toBeVisible();
    expect(screen.queryByLabelText('Déposez le fichier .hbs modifié ici')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revenir au modèle du kit' })).toBeNull();
    expect(screen.getByText('{{case.reference}}')).toBeVisible();
    expect(
      await within(screen.getByRole('region', { name: 'Aperçu : Dossier soldé' })).findByTitle('E-mail « Dossier soldé », avec les données de démonstration'),
    ).toHaveAttribute('sandbox', '');
  });

  it('imports a version, checks it, submits it, publishes it, then goes back to the kit (lot H3)', async () => {
    const { container } = openAs('cl', '/parametres/modeles/e-mails/case-closed');
    // Read by axe without the frame of the preview, which jsdom does not run.
    const cards = () => container.querySelector<HTMLElement>('.columns > div')!;
    expect(await screen.findByRole('heading', { name: 'Dossier soldé', level: 1 })).toBeVisible();
    const kit = (await (await call('cl', '/transactional-emails/case-closed')).json()) as { source: string };
    expect(kit.source.startsWith('{{!-- Objet : Dossier {{case.reference}} soldé --}}\n')).toBe(true);
    expect(screen.getByRole('button', { name: 'Télécharger le modèle' })).toBeVisible();
    expect(await axeViolations(cards())).toEqual([]);
    // A file that runs a script is refused, and never submitted.
    const drop = screen.getByLabelText('Déposez le fichier .hbs modifié ici');
    await userEvent.upload(drop, new File([kit.source.replace('{{#*inline "content"}}', '{{#*inline "content"}}<script>x()</script>')], 'solde.hbs'));
    expect(await screen.findByText('Import refusé : 1 erreur à corriger')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Soumettre pour validation' })).toBeNull();
    await userEvent.upload(
      screen.getByLabelText('Déposez le fichier .hbs corrigé ici'),
      new File([kit.source.replace('Madame, Monsieur,', 'Madame, Monsieur, merci.')], 'solde.hbs'),
    );
    expect(await screen.findByText('Fichier conforme, prêt à être soumis')).toBeVisible();
    expect(await screen.findByRole('region', { name: 'Fichier importé : Dossier soldé' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Soumettre pour validation' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Soumettre' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Valider et publier' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Valider et publier' }));
    expect(await screen.findByText('Version 2 du cabinet publiée')).toBeVisible();
    // « Revenir au modèle du kit »: a new version, the file of the kit, to submit as any other.
    await userEvent.click(screen.getByRole('button', { name: 'Revenir au modèle du kit' }));
    expect(await screen.findByText('Version restaurée, à soumettre')).toBeVisible();
    expect(screen.getByText('case-closed-v1.hbs')).toBeVisible();
    expect(await axeViolations(cards())).toEqual([]);
  });

  it('keeps an e-mail of security as in the kit, down to the API', async () => {
    openAs('ad', '/parametres/modeles/e-mails/staff-password-reset');
    expect(await screen.findByText('E-mail de sécurité')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Télécharger le modèle' })).toBeNull();
    expect(screen.queryByText('Fichier du modèle')).toBeNull();
    expect((await call('ad', '/transactional-emails/staff-password-reset/import', { source: 'x', fileName: 'x.hbs' })).status).toBe(409);
    expect((await call('hb', '/transactional-emails/case-closed/import', { source: 'x', fileName: 'x.hbs' })).status).toBe(403);
  });
});
