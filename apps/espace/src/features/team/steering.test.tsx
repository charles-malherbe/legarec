import { billingTotals, vatNumber, type Member } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axeViolations, figureText, wholeText } from '../../../../../packages/ui/src/testing';
import { resetSettings, setFirmText } from '../../mocks/routes/settings';
import { resetSteering } from '../../mocks/routes/steering';
import { call, mockApi, openAs, showStatistics } from '../../testing';

const server = mockApi();
beforeEach(() => {
  resetSteering();
  resetSettings();
});
/** What the telephony alone can say: never shown without an answer that says it is connected. */
const INVENTED = [/tenues sur 30 jours/, '4 min 05', /en ligne sur/, /synchronisés avec 3CX/];
const inDialog = async () => within(await screen.findByRole('alertdialog'));

it('computes billing totals in cents and VAT numbers', () => {
  expect(
    billingTotals([
      { quantity: 1, unitPrice: 497440 },
      { quantity: 3, unitPrice: 1500 },
    ]),
  ).toEqual({ net: 501940, vat: 100388, gross: 602328 });
  expect(vatNumber('401 228 975')).toMatch(/^FR\d{2} 401 228 975$/);
});

describe('« Rapports » (« Statistiques » from 14 to 17/12/2026) with the section « Activité de l’équipe » (13/12/2026)', () => {
  const nav = () => screen.getByRole('navigation', { name: 'Navigation principale' });
  it('shows the two sections to the Director, « Équipe » in the address, under the same title', async () => {
    const { container } = openAs('ad', '/rapports');
    const sections = await screen.findByRole('tablist', { name: 'Sections des rapports' });
    expect(within(sections).getByRole('tab', { name: 'Recouvrement' })).toHaveAttribute('aria-selected', 'true');
    expect(within(nav()).queryByRole('link', { name: /^Équipe/ })).toBeNull();
    expect(within(nav()).getByRole('link', { name: /^Rapports/ })).toHaveAttribute('href', '/rapports');
    await userEvent.click(within(sections).getByRole('tab', { name: 'Activité de l’équipe' }));
    expect(await screen.findByRole('heading', { name: 'Activité par collaborateur' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Rapports' })).toBeVisible();
    expect(within(screen.getByRole('tablist', { name: 'Sections des rapports' })).getByRole('tab', { name: 'Activité de l’équipe' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await axeViolations(container)).toEqual([]);
  });
  it('gives the accounts a section of their own, « Collaborateurs », after the managers’ activity (17/12/2026)', async () => {
    openAs('ad', '/rapports?onglet=equipe');
    await screen.findByRole('heading', { name: 'Activité par collaborateur' });
    expect(screen.queryByRole('heading', { name: 'Collaborateurs' })).toBeNull();
    await userEvent.click(within(screen.getByRole('tablist', { name: 'Sections des rapports' })).getByRole('tab', { name: 'Collaborateurs' }));
    expect(await screen.findByRole('heading', { name: 'Collaborateurs' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Activité par collaborateur' })).toBeNull();
  });
  it('never shows the personal mobile of a colleague in the list (19/12/2026)', async () => {
    expect((await call('cl', '/account/profile', { personalMobile: '06 12 34 56 78' }, 'PUT')).status).toBe(204);
    openAs('ad', '/rapports?onglet=collaborateurs');
    const list = await screen.findByRole('table', { name: 'Collaborateurs' });
    expect((await within(list).findAllByText(/^Identifiant : /u)).length).toBeGreaterThan(0);
    expect(within(list).queryByText(/Mobile personnel/u)).toBeNull();
    expect(within(list).queryByText(/06\s12\s34\s56\s78/u)).toBeNull();
  });
  it('leads the old address /equipe to the section « Équipe »', async () => {
    openAs('cl', '/equipe');
    expect(await screen.findByRole('heading', { name: 'Activité par collaborateur' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Rapports' })).toBeVisible();
    expect(within(screen.getByRole('tablist', { name: 'Sections des rapports' })).getByRole('tab', { name: 'Activité de l’équipe' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
  it('keeps the Gestionnaire on his own results, without the section « Équipe »', async () => {
    openAs('hb', '/rapports?onglet=equipe');
    expect(await screen.findByRole('heading', { name: 'Vos résultats' })).toBeVisible();
    expect(screen.queryByRole('tablist', { name: 'Sections des rapports' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Activité par collaborateur' })).toBeNull();
    expect(within(nav()).queryByRole('link', { name: /^Équipe/ })).toBeNull();
  });
  it('gives the Developer « Rapports », as the Director (19/12/2026)', async () => {
    openAs('dev', '/rapports?onglet=collaborateurs');
    expect(await screen.findByRole('tablist', { name: 'Sections des rapports' })).toBeVisible();
    expect(within(nav()).getByRole('link', { name: /^Rapports/ })).toBeVisible();
  });
});

describe('members', () => {
  it('refuses a second holder of a unique role', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: /^Créer un compte/ }));
    await userEvent.type(screen.getByLabelText(/Prénom/), 'Zoé');
    await userEvent.type(screen.getByLabelText(/^Nom/), 'Marchand');
    await userEvent.type(screen.getByLabelText(/Adresse professionnelle/), 'zm@legarec.fr');
    await userEvent.selectOptions(screen.getByLabelText('Rôle'), 'COLLECTION_MANAGER');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer l’invitation' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer l’invitation' }));
    expect(await screen.findByText(/unique et déjà attribué à Camille LAURENT/)).toBeInTheDocument();
  });
  it('disables an account with a reason and reassigns its cases', async () => {
    openAs('cl', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Désactiver Thomas GIRAUD' }));
    const dialog = await inDialog();
    expect(dialog.getByText('97 → Camille LAURENT')).toBeVisible();
    await userEvent.type(dialog.getByLabelText('Motif'), 'Départ');
    await userEvent.click(dialog.getByRole('button', { name: 'Désactiver' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Désactiver Thomas GIRAUD' })).toBeNull());
  });
  it('deletes an invitation, expired or not (10/12/2026)', async () => {
    openAs('cl', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('tab', { name: /Invitations/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Supprimer l’invitation de Nadia KACI' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Supprimer cette invitation ?')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Supprimer l’invitation' }));
    expect(await screen.findByText('Invitation supprimée.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Supprimer l’invitation de Nadia KACI' })).toBeNull();
  });
  it('deletes an account that has served by disabling and anonymizing it, and says so first', async () => {
    openAs('cl', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Supprimer le compte de Lucas PERRIN' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Désactivation et anonymisation (compte déjà utilisé)')).toBeVisible();
    expect(dialog.getByText(/Ancien collaborateur/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Supprimer le compte' }));
    expect(await screen.findByText('Compte désactivé et anonymisé.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Supprimer le compte de Lucas PERRIN' })).toBeNull();
    // Never the Director, never oneself.
    expect(screen.queryByRole('button', { name: /Supprimer le compte de Camille LAURENT/ })).toBeNull();
  });
  it('refuses to disable an account whose cases have changed since', async () => {
    openAs('cl', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Désactiver Thomas GIRAUD' }));
    const dialog = await inDialog();
    server.use(http.post('/api/members/:id/disable', () => HttpResponse.json({ code: 'CHANGED' }, { status: 409 })));
    await userEvent.type(dialog.getByLabelText('Motif'), 'Départ');
    await userEvent.click(dialog.getByRole('button', { name: 'Désactiver' }));
    expect(await dialog.findByRole('alert')).toBeVisible();
    expect(screen.queryByText('Compte désactivé, dossiers remis au Responsable.')).toBeNull();
  });
  it('says why the professional address is refused once the field is left', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: /^Créer un compte/ }));
    await userEvent.type(screen.getByLabelText(/Adresse professionnelle/), 'zoe@gmail.com');
    expect(screen.queryByText(/Adresse @legarec\.fr attendue/)).toBeNull();
    await userEvent.tab();
    expect(screen.getByText(/Adresse @legarec\.fr attendue/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Envoyer l’invitation' })).toBeDisabled();
  });
  it('says that a shared address is reserved, and lets administratif@ through (07/12/2026)', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: /^Créer un compte/ }));
    const field = screen.getByLabelText(/Adresse professionnelle/);
    await userEvent.type(field, 'Contact@legarec.fr');
    await userEvent.tab();
    expect(screen.getByText(/Adresse partagée réservée : choisissez une adresse nominative/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Envoyer l’invitation' })).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, 'administratif@legarec.fr');
    await userEvent.tab();
    expect(screen.queryByText(/Adresse partagée réservée/)).toBeNull();
  });
  it('names the chosen period above the calls and opens the goals in Règles et validations', async () => {
    openAs('cl', '/equipe');
    await userEvent.click(await screen.findByRole('tab', { name: /7 jours/ }));
    expect(await screen.findByText(/toute l’équipe · sur 7 jours/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Objectifs de l’équipe/ })).toHaveAttribute('href', '/parametres/regles');
  });
  it('tells that the invitation of a collaborator waits for their mailbox', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: /^Créer un compte/ }));
    await userEvent.type(screen.getByLabelText(/Prénom/), 'Zoé');
    await userEvent.type(screen.getByLabelText(/^Nom/), 'Marchand');
    await userEvent.type(screen.getByLabelText(/Adresse professionnelle/), 'zm@legarec.fr');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer l’invitation' }));
    const dialog = await inDialog();
    expect(dialog.getByText(/dès que sa boîte est créée/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer l’invitation' }));
    expect(await screen.findByText('Compte créé : l’invitation part dès que la boîte existe.')).toBeVisible();
  });
  it('corrects the name of a collaborator, whose address stays that of their mailbox', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Hugo BENALI' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Hugo BENALI' }));
    await userEvent.click(card.getByRole('button', { name: 'Corriger le nom ou l’adresse' }));
    expect(card.getByLabelText(/Adresse e-mail/)).toBeDisabled();
    expect(card.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
    await userEvent.clear(card.getByLabelText(/^Nom/));
    await userEvent.type(card.getByLabelText(/^Nom/), 'Benali-Roux');
    await userEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Hugo BENALI-ROUX')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Compte modifié.')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Gérer : Hugo BENALI-ROUX' })).toBeVisible();
  });
  it('shows and changes the identifier of a collaborator, unique in the firm (19/12/2026)', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    expect(await screen.findByText('Identifiant : hugo.benali')).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Hugo BENALI' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Hugo BENALI' }));
    expect(card.getByText('hugo.benali')).toBeVisible();
    await userEvent.click(card.getByRole('button', { name: 'Corriger le nom ou l’adresse' }));
    const field = card.getByLabelText(/Identifiant de connexion/);
    expect(field).toHaveValue('hugo.benali');
    await userEvent.clear(field);
    await userEvent.type(field, 'hugo@benali');
    await userEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    expect(await card.findByText(/Lettres sans accent, chiffres, points et traits d’union seulement/)).toBeVisible();
    await userEvent.clear(field);
    await userEvent.type(field, 'Camille.Laurent');
    await userEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Enregistrer' }));
    expect(await card.findByText('Cet identifiant est déjà utilisé par un compte.')).toBeVisible();
    await userEvent.clear(field);
    await userEvent.type(field, 'Hugo.Bénali-Roux');
    await userEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    const dialog = await inDialog();
    expect(dialog.getByText('hugo.benali-roux')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Compte modifié.')).toBeVisible();
    expect(await screen.findByText('Identifiant : hugo.benali-roux')).toBeVisible();
  });
  it('gives no identifier to a creditor account', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('tab', { name: /Créanciers/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Claire BESSON' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Claire BESSON' }));
    await userEvent.click(card.getByRole('button', { name: 'Corriger le nom ou l’adresse' }));
    expect(card.queryByLabelText(/Identifiant de connexion/)).toBeNull();
  });
  it('lets nobody correct their own name, but a Director (11/12/2026)', async () => {
    openAs('cl', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Camille LAURENT' }));
    const own = within(screen.getByRole('region', { name: 'Compte de Camille LAURENT' }));
    expect(own.queryByRole('button', { name: 'Corriger le nom ou l’adresse' })).toBeNull();
  });
  it('lets a Director correct their own name', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Marie DUBREUIL' }));
    const own = within(screen.getByRole('region', { name: 'Compte de Marie DUBREUIL' }));
    expect(own.getByRole('button', { name: 'Corriger le nom ou l’adresse' })).toBeVisible();
  });
  it('moves the address of a creditor account, and says when it is taken', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('tab', { name: /Créanciers/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Claire BESSON' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Claire BESSON' }));
    await userEvent.click(card.getByRole('button', { name: 'Corriger le nom ou l’adresse' }));
    const address = card.getByLabelText(/Adresse e-mail/);
    await userEvent.clear(address);
    await userEvent.type(address, 'hb@legarec.fr');
    await userEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Enregistrer' }));
    expect(await card.findByText('Cette adresse est déjà utilisée par un compte.')).toBeVisible();
    await userEvent.clear(address);
    await userEvent.type(address, 'claire.besson@materiauxdelta.example');
    await userEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Compte modifié.')).toBeVisible();
  });
  it('leaves the account of the Director to the Director, and says why its role stays', async () => {
    openAs('cl', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Marie DUBREUIL' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Marie DUBREUIL' }));
    expect(card.queryByRole('button', { name: 'Corriger le nom ou l’adresse' })).toBeNull();
    expect(card.getByText(/Le rôle du Directeur ne se change pas/)).toBeVisible();
  });
  it('changes the role first thing in the account, without offering Director to the manager', async () => {
    openAs('cl', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Hugo BENALI' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Hugo BENALI' }));
    const role = card.getByLabelText('Nouveau rôle');
    expect(within(role).queryByRole('option', { name: 'Directeur' })).toBeNull();
    await userEvent.selectOptions(role, 'COLLECTION_MANAGER');
    await userEvent.click(card.getByRole('button', { name: 'Changer le rôle' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Changer le rôle' }));
    expect(await screen.findByText(/unique et déjà attribué à Camille LAURENT/)).toBeVisible();
  });
  it('lays the account out in titled blocks, and closes it', async () => {
    openAs('cl', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Hugo BENALI' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Hugo BENALI' }));
    for (const title of ['Rôle', 'Connexion et sécurité', 'Identité', 'Activité récente']) expect(card.getByRole('region', { name: title })).toBeVisible();
    expect(
      within(card.getByRole('region', { name: 'Connexion et sécurité' })).getByRole('button', { name: 'Envoyer un lien de réinitialisation' }),
    ).toBeVisible();
    await userEvent.click(card.getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('region', { name: 'Compte de Hugo BENALI' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Gérer : Hugo BENALI' })).toHaveAttribute('aria-expanded', 'false');
  });
  it('hands over an activation link in person, shown once after a summary (05/12/2026)', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('tab', { name: /Invitations/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Lien à remettre : Nadia KACI' }));
    const dialog = await inDialog();
    expect(dialog.getByText(/affiché une seule fois/)).toBeVisible();
    expect(dialog.getByText('nk@legarec.fr')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Tirer le lien' }));
    expect((await screen.findByTestId('handed-link')).textContent).toMatch(/^https:\/\/espace\.legarec\.fr\/activation\/[\w-]{43}$/u);
    expect(screen.getByText(/Remettez-le en main propre à Nadia KACI/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Masquer définitivement' }));
    expect(screen.queryByTestId('handed-link')).toBeNull();
    // Only for an account still invited, by those who administer the team.
    expect((await call('ad', '/members/hb/invitation-link', {})).status).toBe(404);
  });
  it('says why the role of an invitation waits', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('tab', { name: /Invitations/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Nadia KACI' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Nadia KACI' }));
    expect(card.getByText(/une fois l’invitation acceptée/)).toBeVisible();
  });
  it('resets a second factor and unlocks an account, and tells the Director', async () => {
    const { members } = (await (await call('ad', '/members')).json()) as { members: Member[] };
    server.use(
      http.get('/api/members', () =>
        HttpResponse.json({
          members: members.map((item) => ({ ...item, locked: item.id === 'hb' })),
          canInvite: false,
          canDisable: false,
          canEditExtension: true,
          canSupport: true,
          creditors: [],
        }),
      ),
      http.post('/api/members/hb/unlock', () => new HttpResponse(null, { status: 204 })),
    );
    openAs('dev', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Hugo BENALI' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Hugo BENALI' }));
    expect(card.getByText('Bloqué')).toBeVisible();
    await userEvent.click(card.getByRole('button', { name: 'Débloquer' }));
    const unlocking = await inDialog();
    expect(unlocking.getByText(/Le Directeur en est prévenu/)).toBeVisible();
    await userEvent.click(unlocking.getByRole('button', { name: 'Débloquer' }));
    expect(await screen.findByText('Compte débloqué.')).toBeVisible();
    await userEvent.click(card.getByRole('button', { name: 'Réinitialiser la double authentification' }));
    const resetting = await inDialog();
    expect(resetting.getByText(/vérifié l’identité de la personne/)).toBeVisible();
    await userEvent.click(resetting.getByRole('button', { name: 'Réinitialiser' }));
    expect(await screen.findByText('Double authentification réinitialisée.')).toBeVisible();
  });
  it('keeps the window open, and says so, when the support is refused', async () => {
    openAs('dev', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Hugo BENALI' }));
    const card = within(screen.getByRole('region', { name: 'Compte de Hugo BENALI' }));
    for (const refusal of [() => HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 }), () => HttpResponse.error()]) {
      server.use(http.post('/api/members/:id/reset-link', refusal, { once: true }));
      await userEvent.click(card.getByRole('button', { name: 'Envoyer un lien de réinitialisation' }));
      const dialog = await inDialog();
      await userEvent.click(dialog.getByRole('button', { name: 'Envoyer le lien' }));
      expect(await dialog.findByRole('alert')).toHaveTextContent('L’action n’a pas abouti');
      expect(screen.queryByText('Lien de réinitialisation envoyé.')).toBeNull();
      await userEvent.click(dialog.getByRole('button', { name: 'Annuler' }));
    }
  });
  it('has no axe violation in the account of someone, nor in what it asks to confirm', async () => {
    const { members } = (await (await call('ad', '/members')).json()) as { members: Member[] };
    server.use(
      http.get('/api/members', () =>
        HttpResponse.json({
          members: members.map((item) => ({ ...item, locked: true, activity: [{ what: 'Connexion réussie', when: 'À l’instant' }] })),
          canInvite: true,
          canDisable: true,
          canEditExtension: true,
          canSupport: true,
          creditors: [],
        }),
      ),
    );
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : Hugo BENALI' }));
    const card = screen.getByRole('region', { name: 'Compte de Hugo BENALI' });
    expect(card).toHaveFocus();
    expect(await axeViolations(card)).toEqual([]);
    await userEvent.click(within(card).getByRole('button', { name: 'Débloquer' }));
    expect(await axeViolations(await screen.findByRole('alertdialog'))).toEqual([]);
    // Nobody is told of what the Director does themselves.
    expect((await inDialog()).queryByText(/Le Directeur en est prévenu/)).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  it.each([
    // [who, whose account, buttons shown]
    ['ad', 'Nora PETIT', ['Envoyer un lien de réinitialisation', 'Réinitialiser la double authentification']],
    ['dev', 'Hugo BENALI', ['Envoyer un lien de réinitialisation', 'Réinitialiser la double authentification', 'Exiger la 2FA']],
    ['dev', 'Nora PETIT', []],
    ['cl', 'Hugo BENALI', ['Envoyer un lien de réinitialisation', 'Exiger la 2FA']],
    ['cl', 'Nora PETIT', ['Envoyer un lien de réinitialisation']],
    ['cl', 'Marie DUBREUIL', []],
    ['cl', 'Camille LAURENT', []],
  ])('shows to %s, for the account of %s, only what may be done', async (who, name, shown) => {
    openAs(who, '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: `Gérer : ${name}` }));
    const card = within(screen.getByRole('region', { name: `Compte de ${name}` }));
    const support = ['Envoyer un lien de réinitialisation', 'Exiger la 2FA', 'Réinitialiser la double authentification', 'Débloquer'];
    expect(support.filter((label) => card.queryByRole('button', { name: label })).sort()).toEqual([...shown].sort());
  });
  it('gives the Developer the accounts and extensions, and the team, as the Director (19/12/2026)', async () => {
    openAs('dev', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier le poste de Thomas GIRAUD' }));
    await userEvent.type(screen.getByLabelText('Poste de Thomas'), '104');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Poste 3CX enregistré.')).toBeVisible();
    expect((await call('dev', '/team')).status).toBe(200);
    expect((await call('hb', '/members')).status).toBe(403);
    expect((await call('cl', '/members/hb/extension', { extension: '101' }, 'PUT')).status).toBe(403);
  });
  it('lets the Director set an extension too (06/12/2026)', async () => {
    openAs('ad', '/rapports?onglet=collaborateurs');
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier le poste de Thomas GIRAUD' }));
    await userEvent.type(screen.getByLabelText('Poste de Thomas'), '105');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Poste 3CX enregistré.')).toBeVisible();
  });
  it('refuses the team screen to a Claims officer', async () => {
    openAs('hb', '/equipe');
    expect(await screen.findByRole('heading', { name: 'Accès réservé' })).toBeVisible();
    // Nothing of the screen is drawn for them, not even its frame.
    for (const text of INVENTED) expect(screen.queryByText(text)).toBeNull();
    expect(screen.queryByText('Appels passés')).toBeNull();
  });
});

describe('billing', () => {
  it('shows the delegation banner to the Collection manager and confirms the issue', async () => {
    setFirmText('address', '10 rue de la Paix, 75002 Paris');
    setFirmText('siren', '732829007');
    setFirmText('vat', 'FR44732829007');
    setFirmText('rcs', 'SAS au capital de 10 000 €, RCS Paris 732 829 007');
    openAs('cl', '/facturation');
    expect(await screen.findByText('Pour le compte du Directeur')).toBeVisible();
    // No amount is given as an example (24/12/2026): it is typed first.
    await userEvent.type(await screen.findByLabelText('Prix unitaire HT, ligne 1'), '450');
    await userEvent.click(await screen.findByRole('button', { name: 'Émettre la facture' }));
    const dialog = await inDialog();
    expect(dialog.getByText(/avoir/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Émettre la facture' }));
    expect(await screen.findByText(wholeText('Facture FA-2026-0118 émise.'))).toBeVisible();
  });
  it('shows no banner to the Director and refuses the others', async () => {
    openAs('ad', '/facturation');
    await screen.findByRole('button', { name: 'Émettre la facture' });
    expect(screen.queryByText('Pour le compte du Directeur')).toBeNull();
    expect((await call('hb', '/billing')).status).toBe(403);
    // The administrative delegation of the Developer opens the billing (question 275).
    expect((await call('dev', '/billing')).status).toBe(200);
  });
  it('says so when the API refuses, and stands without any creditor', async () => {
    const firm = {
      name: 'LEGAREC',
      address: '[ADRESSE DU CABINET]',
      phone: '01 87 88 02 98',
      email: 'administratif@legarec.fr',
      siren: '[SIREN]',
      vat: '[N° TVA]',
      signer: '',
      legalForm: '',
      rcs: '',
      lateRate: '',
    };
    let clients = [{ id: 'nova', name: 'Atelier Nova', legal: 'Atelier Nova SAS', siren: '', address: '', signer: '' }];
    server.use(
      http.get('/api/billing', () => HttpResponse.json({ firm, clients, documents: [], nextNumbers: { INVOICE: 'FA-2026-0001' }, stats: [] })),
      http.post('/api/billing', () => HttpResponse.json({ code: 'CHANGED' }, { status: 409 })),
    );
    const first = openAs('ad', '/facturation');
    await userEvent.type(await screen.findByLabelText('Prix unitaire HT, ligne 1'), '450');
    await userEvent.click(await screen.findByRole('button', { name: 'Émettre la facture' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Émettre la facture' }));
    expect(await screen.findByText(/La facture a changé depuis l’affichage : rien n’a été fait/)).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    // Without any creditor, the template of the invoice, nothing to issue (29/12/2026).
    first.unmount();
    clients = [];
    openAs('ad', '/facturation');
    expect(await screen.findByText('Aucun client à facturer')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Émettre la facture' })).toBeNull();
    // A type whose next number is not given shows no provisional number; without any creditor, a quote goes to a prospect.
    await userEvent.click(screen.getByRole('radio', { name: /^Devis/ }));
    expect(screen.queryByText(/\(provisoire\)/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Enregistrer le brouillon' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/^Raison sociale/), 'Atelier Nova');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }));
    expect(await screen.findByText(/Le devis a changé depuis l’affichage/)).toBeVisible();
  });
});

it('marks notifications as read and undoes it', async () => {
  openAs('cl', '/notifications');
  await userEvent.click(
    await screen.findByRole('button', { name: /Tout marquer comme lu \(/ }).catch(() => screen.getAllByRole('button', { name: /Tout marquer comme lu/ })[0]!),
  );
  expect(await screen.findByText(/^0 non lue/)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(await screen.findByText(/^4 non lues/)).toBeVisible();
});

it('limits reports to the officer’s own results', async () => {
  const data = (await (await call('hb', '/reports?creditor=all')).json()) as { scope: string; team: { id: string }[] };
  expect(data.scope).toBe('PERSONAL');
  expect(data.team.map((item) => item.id)).toEqual(['hb']);
  expect((await call('dev', '/reports?creditor=all')).status).toBe(200);
});

describe('the recordings of the calls (question 245)', () => {
  it('plays the recording read from the API, pauses it, then goes on', async () => {
    const played: string[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:enregistrement');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src);
      // As a browser does: the player follows what the sound says.
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    });
    const paused = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      this.dispatchEvent(new Event('pause'));
    });
    openAs('cl', '/equipe');
    await userEvent.click(await screen.findByRole('button', { name: 'Écouter : appel 11:42, Groupe Hélio' }));
    expect(await screen.findByRole('button', { name: 'Pause : appel 11:42, Groupe Hélio' })).toHaveAttribute('aria-pressed', 'true');
    expect(played).toEqual(['blob:enregistrement']);
    await userEvent.click(screen.getByRole('button', { name: 'Pause : appel 11:42, Groupe Hélio' }));
    expect(await screen.findByRole('button', { name: 'Écouter : appel 11:42, Groupe Hélio' })).toBeVisible();
    expect(paused).toHaveBeenCalled();
    // Paused, its player stays until it is closed (22/12/2026).
    expect(screen.getByRole('group', { name: 'Lecteur : appel 11:42, Groupe Hélio' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Fermer le lecteur' }));
    expect(screen.queryByRole('group', { name: /^Lecteur/u })).toBeNull();
    vi.restoreAllMocks();
  });
  it('says when the recording cannot be read', async () => {
    server.use(http.get('/api/calls/recordings/:id', () => HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 })));
    openAs('cl', '/equipe');
    await userEvent.click(await screen.findByRole('button', { name: 'Écouter : appel 11:42, Groupe Hélio' }));
    expect(await screen.findByText('Enregistrement indisponible.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Écouter : appel 11:42, Groupe Hélio' })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('what the API answers before the telephony', () => {
  it('shows the team without presence, calls nor promises', async () => {
    const agent = {
      id: 'u1',
      name: 'Hugo Benali',
      roleLabel: 'Gestionnaire de créances',
      scope: 'Médiatel',
      book: '2 débiteurs · 1 500.00 €',
      cashed: 123400,
      presence: 'AWAY',
      status: '—',
      calls: 0,
      goal: 0,
      reached: 0,
      promises: 0,
      promisedAmount: 0,
      average: '—',
      kept: 0,
      login: '—',
      pause: '—',
      live: null,
      hours: [],
    };
    server.use(http.get('/api/team', () => HttpResponse.json({ agents: [agent], calls: [], callsTotal: 0, alerts: [], telephony: false })));
    const { container } = openAs('cl', '/equipe');
    expect(await screen.findByText(/non connectée : statuts, appels et promesses s’afficheront avec 3CX/)).toBeVisible();
    await showStatistics();
    expect(screen.getAllByText('2 débiteurs · 1 500.00 €')).not.toHaveLength(0);
    expect(screen.getAllByText(/^1\s234\s€$/u).length).toBeGreaterThan(0);
    // Nothing the telephony alone knows: no presence, no goal, no promise kept, no duration, no call.
    for (const text of [
      /en ligne sur/,
      'Absent',
      '4 min 05',
      /78 % tenues/,
      'Promesses tenues (30 j)',
      'Première connexion',
      'Temps en pause',
      'Appels par heure',
    ])
      expect(screen.queryByText(text)).toBeNull();
    expect(screen.queryByRole('heading', { name: "Points d'attention" })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Appels passés' })).toBeNull();
    expect(screen.getAllByText('avec la téléphonie (3CX)')).toHaveLength(3);
    // No column of dashes: the book in their place (06/12/2026).
    const managers = screen.getByRole('table', { name: 'Activité par collaborateur' });
    expect(within(managers).getByRole('columnheader', { name: 'Portefeuille suivi' })).toBeVisible();
    for (const name of ['Statut', 'Appels passés', 'Joints', 'Promesses', 'Durée moy.'])
      expect(within(managers).queryByRole('columnheader', { name })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Créancier' })).toBeNull();
    // No search field of its own (28/12/2026): every manager is listed.
    expect(screen.queryByPlaceholderText('Gestionnaire, créancier suivi…')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(within(managers).getAllByText(/Hugo/u).length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);
  });
  it('shows the promises Legarec reads, and the monthly goal over 30 days, without the telephony', async () => {
    const agent = {
      id: 'u1',
      name: 'Hugo Benali',
      roleLabel: 'Gestionnaire de créances',
      scope: 'Médiatel',
      book: '2 débiteurs · 1 500.00 €',
      cashed: 1_000_000,
      presence: 'AWAY',
      status: '—',
      calls: 0,
      goal: 0,
      reached: 0,
      promises: 3,
      promisedAmount: 150_000,
      average: '—',
      kept: 67,
      login: '—',
      pause: '—',
      live: null,
      hours: [],
    };
    const answer = { agents: [agent], calls: [], callsTotal: 0, alerts: [], telephony: false, promises: true, promisesKept: 67, cashGoal: 4_000_000 };
    server.use(http.get('/api/team', () => HttpResponse.json(answer)));
    const { container } = openAs('cl', '/equipe');
    expect(await screen.findByText(/non connectée : statuts et appels s’afficheront avec 3CX/)).toBeVisible();
    await showStatistics();
    // On the line of the manager, and no longer among the figures of the page: four, not five (26/12/2026).
    expect(screen.getAllByText(figureText(/^3 · 1\s500(,00)?\s€$/u))).not.toHaveLength(0);
    const figures = within(screen.getByRole('region', { name: "Activité de l'équipe" }));
    for (const name of ['Appels passés', 'Taux de joignabilité', 'Encaissé', 'Durée moyenne']) expect(figures.getByText(name)).toBeVisible();
    expect(figures.queryByText('Promesses obtenues')).toBeNull();
    expect(screen.getByText('Promesses tenues (30 j)')).toBeVisible();
    expect(screen.getByText(figureText('67 %'))).toBeVisible();
    // The goal is monthly: shown against the 30 days only.
    expect(screen.queryByText(/^objectif/)).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: /30 jours/ }));
    expect(await screen.findByText(/^objectif 40\s000\s€ par mois$/u)).toBeVisible();
    // Calls, presence and durations stay with the telephony.
    expect(screen.getAllByText('avec la téléphonie (3CX)')).toHaveLength(3);
    expect(screen.queryByRole('table', { name: 'Appels passés' })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
  it('shows the figures of the telephony only when the answer says it is connected, and takes them from it', async () => {
    const { container } = openAs('cl', '/equipe');
    await showStatistics();
    expect(await screen.findByText('4 min 05')).toBeVisible();
    expect(screen.queryByText('78 % tenues sur 30 jours')).toBeNull();
    expect(screen.getByText(/synchronisés avec 3CX/)).toBeVisible();
    // The calls of each hour as Mantine bars (13/12/2026): said to screen readers, each hour and its calls written.
    const hours = screen.getByRole('img', {
      name: 'Appels par heure de Camille LAURENT, de 8 h à 18 h : 8 h 2, 9 h 3, 10 h 2, 11 h 1, 12 h 0, 13 h 2, 14 h 3, 15 h 3, 16 h 2, 17 h 0, 18 h 0',
    });
    expect(within(hours).getByText('18')).toBeVisible();
    expect(within(hours).getAllByText('3')).toHaveLength(3);
    expect(await axeViolations(container)).toEqual([]);
  });
  it('shows no figure of the telephony while the answer is awaited, nor after a refusal or a failure', async () => {
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.get('/api/team', async () => {
        await waiting;
        return HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 });
      }),
    );
    const first = openAs('cl', '/equipe');
    // Loading: the frames of the four figures, and no word under them.
    await showStatistics();
    expect(await screen.findByRole('region', { name: "Activité de l'équipe" })).toBeVisible();
    const shown = () => {
      for (const text of INVENTED) expect(screen.queryByText(text)).toBeNull();
      expect(screen.queryByRole('table', { name: 'Appels passés' })).toBeNull();
      expect(screen.queryByText('Aucun appel')).toBeNull();
    };
    shown();
    answer();
    // Refused: the error of the screen, and still none of them.
    const failed = () => screen.findAllByRole('button', { name: 'Réessayer' }, { timeout: 5000 });
    await failed();
    expect(screen.queryByRole('region', { name: "Activité de l'équipe" })).toBeNull();
    shown();
    first.unmount();
    for (const failing of [
      () => HttpResponse.json({ code: 'INTERNAL' }, { status: 500 }),
      () => HttpResponse.error(),
      // An answer the contract refuses.
      () => HttpResponse.json({ agents: 'aucun' }),
    ]) {
      server.use(http.get('/api/team', failing));
      const view = openAs('cl', '/equipe');
      await failed();
      shown();
      view.unmount();
    }
    // An answer of before the field: not said connected, so not shown as connected.
    server.use(http.get('/api/team', () => HttpResponse.json({ agents: [], calls: [], callsTotal: 0, alerts: [] })));
    openAs('cl', '/equipe');
    expect(await screen.findByText(/non connectée : statuts/)).toBeVisible();
    shown();
  }, 30_000);
  it('gives each manager their figures of the period, what is late, their cases and the goal of the month', async () => {
    const report = { text: 'Décembre 2026 (au 11/12)', kpis: [], bars: [] };
    const none = { calls: 0, promises: 0, promisedAmount: 0, reminders: 0, recovered: 0 };
    const line = (id: string, name: string, calls: number, recovered: number, overdueReminders: number, kept: number | null) => ({
      id,
      name,
      cases: 3,
      overdueReminders,
      kept,
      rate: 50,
      periods: { month: { calls, promises: 2, promisedAmount: 150_000, reminders: 7, recovered }, quarter: none, year: none },
    });
    server.use(
      http.get('/api/reports', () =>
        HttpResponse.json({
          scope: 'GLOBAL',
          periods: { month: report, quarter: report, year: report },
          outcomes: [],
          promisesKept: 75,
          team: [line('hb', 'Hugo Benali', 12, 600_000, 4, 75), line('sm', 'Sarah Morel', 30, 1_300_000, 0, null)],
          unassigned: { month: 100_000, quarter: 0, year: 0 },
          monthlyGoal: 4_000_000,
          scheduled: [],
        }),
      ),
    );
    const { container } = openAs('ad', '/rapports?onglet=performances&periode=mois');
    const table = within(await screen.findByRole('table', { name: 'Performance des collaborateurs' }));
    const names = () =>
      table
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getByText(/^(Hugo|Sarah) /u).textContent);
    expect(names()).toEqual(['Hugo BENALI', 'Sarah MOREL']);
    const row = within(table.getByText('Hugo BENALI').closest('tr')!);
    expect(row.getByText('4 en retard')).toBeVisible();
    expect(row.getByText('75 % tenues')).toBeVisible();
    expect(row.getByText(/^2 · 1\s500\s€$/u)).toBeVisible();
    expect(row.getByText(/^6\s000\s€$/u)).toBeVisible();
    expect(row.getByRole('link', { name: 'Voir les dossiers de Hugo BENALI' })).toHaveAttribute('href', '/debiteurs?gestionnaire=hb');
    // 6 000 + 13 000 + 1 000 on the cases of nobody, against the goal: its gauge says it (13/12/2026).
    expect(screen.getByText(/^20\s000\s€ sur 40\s000\s€ · 50 %$/u)).toBeVisible();
    expect(screen.getByRole('img', { name: 'Objectif du mois atteint à 50 %' })).toBeInTheDocument();
    expect(screen.getByText(/1\s000\s€ recouvrés sur les dossiers sans gestionnaire/u)).toBeVisible();
    // The recovered of each one as bars, by name, with the cases of nobody: never ranked, whatever the table sorts.
    const shares = /^Recouvré par collaborateur : Hugo BENALI 6\s000\s€, Sarah MOREL 13\s000\s€, Sans gestionnaire 1\s000\s€$/u;
    expect(screen.getByRole('img', { name: shares })).toBeInTheDocument();
    await userEvent.click(table.getByRole('button', { name: 'Appels' }));
    expect(names()).toEqual(['Sarah MOREL', 'Hugo BENALI']);
    expect(screen.getByRole('img', { name: shares })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    // Another period: its own figures, and no goal of a month.
    await userEvent.click(screen.getByRole('tab', { name: 'Année' }));
    expect(screen.queryByText('Objectif du mois')).toBeNull();
    expect(screen.queryByRole('img', { name: /^Objectif du mois/u })).toBeNull();
    expect(row.queryByText(/^6\s000\s€$/u)).toBeNull();
  });
  it('opens the cases of the manager picked in the reports', async () => {
    const asked: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('/cases/search')) asked.push(new URL(request.url).searchParams.get('officer') ?? '');
    });
    openAs('ad', '/debiteurs?gestionnaire=hb');
    expect(await screen.findByRole('combobox', { name: 'Gestionnaire' })).toHaveValue('hb');
    await vi.waitFor(() => expect(asked).toContain('hb'));
    expect(asked).not.toContain('all');
    server.events.removeAllListeners();
  });
  it('shows no scheduled report nor what it does not know', async () => {
    const report = { text: 'Année 2026 (au 26/11)', kpis: [{ label: 'Recouvré', value: '600.00 €', delta: '2 paiements', tone: 'neutral' }], bars: [] };
    server.use(
      http.get('/api/reports', () =>
        HttpResponse.json({
          scope: 'TEAM',
          periods: { month: report, quarter: report, year: report },
          outcomes: [{ label: 'Recouvré intégralement', percent: 100, tone: 'success' }],
          promisesKept: null,
          team: [
            {
              id: 'u1',
              name: 'Hugo Benali',
              cases: 3,
              overdueReminders: 0,
              kept: null,
              rate: 50,
              periods: {
                month: { calls: 0, promises: 0, promisedAmount: 0, reminders: 0, recovered: 0 },
                quarter: { calls: 0, promises: 0, promisedAmount: 0, reminders: 0, recovered: 0 },
                year: { calls: 0, promises: 0, promisedAmount: 0, reminders: 0, recovered: 60_000 },
              },
            },
          ],
          unassigned: { month: 0, quarter: 0, year: 0 },
          scheduled: [],
        }),
      ),
    );
    const { container } = openAs('cl', '/rapports');
    expect(await screen.findByRole('heading', { name: 'Issue des dossiers clos' })).toBeVisible();
    expect(screen.queryByText(/Promesses de paiement tenues/)).toBeNull();
    // The managers have their section since 20/12/2026.
    expect(screen.queryByText('Hugo BENALI')).toBeNull();
    expect(screen.queryByText('Rapports programmés')).toBeNull();
    // The issues as a ring, each share written in its legend (13/12/2026); a single manager: nothing to compare.
    const issues = within(screen.getByRole('complementary', { name: 'Issue des dossiers' }));
    expect(issues.getByRole('img', { name: /^Issue des dossiers clos : Recouvré intégralement 100\s%$/u })).toBeInTheDocument();
    // The figure, then its unit written smaller (Chiffre).
    expect(issues.getByText(/^100$/u)).toHaveTextContent(/^100\s%$/u);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('tab', { name: 'Performances' }));
    const row = within((await screen.findByText('Hugo BENALI')).closest('tr')!);
    expect(row.queryByText(/tenues|en retard/u)).toBeNull();
    expect(screen.queryByRole('img', { name: /^Recouvré par collaborateur/u })).toBeNull();
    await showStatistics();
    expect(within(screen.getByRole('region', { name: 'Indicateurs de l’équipe' })).getByText('Dossiers en cours')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Issue des dossiers clos' })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
  it('schedules a report for members of the team, confirmed with its summary, then changes it', async () => {
    const { container } = openAs('cl', '/rapports');
    const card = within(await screen.findByRole('complementary', { name: 'Rapports programmés' }));
    await userEvent.click(card.getByRole('button', { name: 'Ajouter' }));
    await userEvent.type(card.getByLabelText(/Nom du rapport/), 'Synthèse du lundi');
    // The Developer reads every case since 19/12/2026: offered too.
    expect(card.getByRole('checkbox', { name: /Nora PETIT/ })).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Programmer' })).toBeDisabled();
    await userEvent.click(card.getByRole('checkbox', { name: /Hugo BENALI/ }));
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(card.getByRole('button', { name: 'Programmer' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Chaque lundi à 8:00')).toBeInTheDocument();
    expect(dialog.getByText('Hugo BENALI')).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Programmer' }));
    expect(await card.findByText('Chaque lundi à 8:00 · 1 destinataire · PDF et CSV par e-mail')).toBeInTheDocument();

    await userEvent.click(card.getByRole('button', { name: 'Modifier le rapport Synthèse du lundi' }));
    await userEvent.selectOptions(card.getByLabelText('Envoi'), 'MONTHLY');
    await userEvent.click(card.getByRole('checkbox', { name: /Sarah MOREL/ }));
    await userEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Enregistrer' }));
    expect(await card.findByText('Le 1er du mois à 8:00 · 2 destinataires · PDF et CSV par e-mail')).toBeInTheDocument();
  }, 30_000);
  it('shows no scheduled report to an officer', async () => {
    openAs('hb', '/rapports');
    await screen.findByText(/· vos dossiers/);
    expect(screen.queryByText('Rapports programmés')).toBeNull();
  });
  it('says how each figure moved against the previous period (22/12/2026)', async () => {
    openAs('cl', '/rapports');
    await showStatistics();
    const figures = within(await screen.findByRole('region', { name: 'Indicateurs de la période' }));
    expect(await figures.findByText(/^\+18\s% vs 2025$/u)).toHaveAttribute('data-tone', 'success');
    // What is entrusted is neither good nor bad.
    expect(figures.getByText(/^\+7,5\s% vs 2025$/u)).toHaveAttribute('data-tone', 'default');
    // The rate is its figure alone: a bar made its card taller than those of the other pages (02/01/2027).
    expect(figures.queryByRole('progressbar')).toBeNull();
  });
  it('opens on the month, week by week, while the year is nearly empty, and keeps the year once picked (22/12/2026)', async () => {
    const report = (text: string, bars: [string, number][]) => ({
      text,
      kpis: [],
      bars: bars.map(([label, recovered]) => ({ label, entrusted: 0, recovered })),
    });
    const year = report('Année 2026 (au 22/12)', [
      ['Oct.', 0],
      ['Nov.', 90_000],
      ['Déc.', 120_000],
    ]);
    server.use(
      http.get('/api/reports', () =>
        HttpResponse.json({
          scope: 'TEAM',
          periods: { month: report('Décembre 2026 (au 22/12)', [['1–7', 120_000]]), quarter: year, year },
          outcomes: [],
          promisesKept: null,
          team: [],
          unassigned: { month: 0, quarter: 0, year: 0 },
          scheduled: [],
        }),
      ),
    );
    openAs('cl', '/rapports');
    expect(await screen.findByRole('tab', { name: 'Mois', selected: true })).toBeVisible();
    expect(screen.getByText(/^Décembre 2026/u)).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Année' }));
    expect(await screen.findByText(/^Année 2026/u)).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Année', selected: true })).toBeVisible();
  });
  it('gives the figures of the chart as a table, « Voir les données »', async () => {
    const report = {
      text: 'Année 2026 (au 26/11)',
      kpis: [],
      bars: [
        { label: 'Oct.', entrusted: 4_820_000, recovered: 1_284_560 },
        { label: 'Nov.', entrusted: 3_000_000, recovered: 900_000 },
      ],
    };
    server.use(
      http.get('/api/reports', () =>
        HttpResponse.json({
          scope: 'TEAM',
          periods: { month: report, quarter: report, year: report },
          outcomes: [],
          promisesKept: null,
          team: [],
          unassigned: { month: 0, quarter: 0, year: 0 },
          scheduled: [],
        }),
      ),
    );
    const { container } = openAs('cl', '/rapports');
    // Mantine bars, each amount written under its bar (13/12/2026): in thousands from 10 000 €, whole below.
    const chart = await screen.findByRole('img', {
      name: /^Créances confiées et montants recouvrés : Oct\. Confié 48\sk€ et Recouvré 13\sk€, Nov\. Confié 30\sk€ et Recouvré 9\s000\s€$/u,
    });
    expect(within(chart).getByText('Confié')).toBeVisible();
    expect(within(chart).getByText('Oct.')).toBeVisible();
    expect(within(chart).getByText(/^9\s000$/u)).toHaveTextContent(/^9\s000\s€$/u);
    await userEvent.click(await screen.findByText('Voir les données'));
    const table = within(screen.getByRole('table', { name: 'Créances confiées et montants recouvrés' }));
    const row = within(table.getByText('Oct.').closest('tr')!);
    expect(row.getByText(/^48\s200\s€$/u)).toBeVisible();
    expect(row.getByText(/^12\s846\s€$/u)).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });
});
