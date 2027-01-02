import { firmGroups } from '@legarec/contracts';
import { checkTextTemplate } from '@legarec/contracts';
import { catalogueZones, specOf, TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axeViolations, figureText, enterCode } from '../../../../../packages/ui/src/testing';
import { resetAccounts } from '../../mocks/routes/account';
import { resetCollection } from '../../mocks/routes/collection';
import { resetSettings } from '../../mocks/routes/settings';
import { resetSteering } from '../../mocks/routes/steering';
import { resetTemplates } from '../../mocks/routes/templates';
import { call, mockApi, openAs, showStatistics } from '../../testing';

const server = mockApi();
afterEach(() => {
  resetSettings();
  resetTemplates();
  resetSteering();
  resetAccounts();
  resetCollection();
});
const inDialog = async () => within(await screen.findByRole('alertdialog'));
/** A card of the page, by its title. */
const card = async (title: string) => (await screen.findByRole('heading', { name: title, level: 2 })).closest('section')!;

describe('settings', () => {
  it('saves the plan threshold under the administrative delegation, with undo', async () => {
    openAs('cl', '/parametres/regles');
    expect(await screen.findByText(/Pour le compte du Directeur/)).toBeVisible();
    await userEvent.selectOptions(await screen.findByLabelText('Durée maximale sans validation'), '12 mois');
    expect(screen.getByText(/Modifications non enregistrées dans/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.getByLabelText('Durée maximale sans validation')).toHaveValue('6 mois'));
  });
  it('takes the interest rate of a semester, typed by the Director, after a confirmation', async () => {
    openAs('ad', '/parametres/regles');
    await userEvent.type(await screen.findByLabelText('Valeur'), '2,5');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le taux' }));
    expect(await screen.findByText('2,50 %')).toBeVisible();
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Enregistrer le taux' }));
    expect(await screen.findByText('Taux enregistré.')).toBeVisible();
    expect(await screen.findByRole('cell', { name: '2,50 %' })).toBeVisible();
    // Modifier takes the row back into the form.
    const name = /^Taux de la BCE, (1er|2d) semestre \d{4}$/u;
    await userEvent.click(screen.getByRole('button', { name: (text) => text.startsWith('Modifier : ') && name.test(text.slice(11)) }));
    expect(screen.getByLabelText('Valeur')).toHaveValue('2,50');
    // Supprimer asks first, then can be undone.
    await userEvent.click(screen.getByRole('button', { name: (text) => text.startsWith('Supprimer : ') && name.test(text.slice(12)) }));
    expect((await inDialog()).getByText('Sans taux, aucun intérêt n’est calculé pour ce semestre.')).toBeVisible();
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Supprimer le taux' }));
    expect(await screen.findByText('Taux supprimé.')).toBeVisible();
    expect(await screen.findByText('Aucun taux saisi')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByRole('cell', { name: '2,50 %' })).toBeVisible();
  });
  it('offers neither Modifier nor Supprimer to an officer, and the API refuses the removal', async () => {
    openAs('hb', '/parametres/regles');
    expect(await screen.findByText('Aucun taux saisi')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Enregistrer le taux' })).toBeNull();
    expect((await call('hb', '/interest-rates/removal', { kind: 'ECB', validFrom: '2026-07-01', expected: 215 })).status).toBe(403);
  });
  it('is read-only for an officer and refused by the API', async () => {
    openAs('hb', '/parametres/regles');
    expect(await screen.findByText('Lecture seule')).toBeVisible();
    expect(await screen.findByLabelText('Durée maximale sans validation')).toBeDisabled();
    expect((await call('hb', '/settings/firm/regles?version=0', { duration: '12 mois' }, 'PUT')).status).toBe(403);
    // The Developer, with the rights of the Director and no delegation (19/12/2026).
    expect((await call('dev', '/settings/firm/regles?version=0', {}, 'PUT')).status).toBe(204);
    expect((await call('ad', '/settings/firm/regles?version=0', { duration: '3 mois' }, 'PUT')).status).toBe(204);
  });
  it('refuses an option out of the list and never takes a text between brackets for bank details', async () => {
    expect((await call('ad', '/settings/firm/regles?version=0', { duration: 'illimitée' }, 'PUT')).status).toBe(422);
    for (const iban of ['[AUTRE]', 'FR7612345']) expect((await call('ad', '/settings/firm/cabinet?version=0', { iban }, 'PUT')).status).toBe(422);
    expect((await call('ad', '/settings/firm/cabinet?version=0', { iban: '[IBAN DU COMPTE DÉDIÉ]' }, 'PUT')).status).toBe(204);
    expect(await (await call('ad', '/settings/technical/audit')).text()).not.toContain('Identifiants du cabinet modifiés');
  });
  it('lets the Director validate a plan on his own cases only, then the creditor agree (question 86)', async () => {
    const roles = openAs('ad', '/parametres/roles');
    const row = (await screen.findByRole('rowheader', { name: /^Valider un échéancier, une remise ou un abandon de créance/u })).closest('tr')!;
    expect(
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['Tous', 'Ses dossiers', 'Oui', 'Non']);
    roles.unmount();
    openAs('ad', '/parametres/regles');
    expect(
      await screen.findByText('Validation par le Responsable du recouvrement (par le Directeur sur ses dossiers), puis accord du créancier'),
    ).toBeVisible();
  });
  it('shows the roles, their accounts and the delegations to the Director, with who may do what (13/12/2026)', async () => {
    openAs('ad', '/parametres/roles');
    const roles = within(await card('Les rôles'));
    // Several Directors and Developers, a single Responsable (07/12/2026); the active accounts of each role.
    const tile = (name: string) => within(roles.getByRole('heading', { name, level: 3 }).closest('li')!);
    expect(await tile('Directeur').findByText('Un ou plusieurs comptes · 1 actif')).toBeVisible();
    expect(tile('Directeur').getByText('Votre rôle')).toBeVisible();
    expect(tile('Responsable du recouvrement').getByText('Un seul compte · 1 actif')).toBeVisible();
    expect(tile('Gestionnaire de créances').getByText('Un ou plusieurs comptes · 3 actifs')).toBeVisible();
    expect(tile('Créancier').getByText('Un ou plusieurs comptes par créancier · 1 actif')).toBeVisible();
    expect(roles.getByRole('link', { name: 'Comptes utilisateurs' })).toHaveAttribute('href', '/parametres/users');
    // Where each delegation stands, and where a Director changes it.
    // The manager's alone since 19/12/2026: the Developer has the rights of the Director by his role.
    const delegations = within(await card('Délégations du Directeur'));
    expect(delegations.queryByRole('list', { name: 'État de la délégation technique' })).toBeNull();
    expect(
      within(await delegations.findByRole('list', { name: 'État de la délégation administrative' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Responsable du recouvrement : active']);
    expect(delegations.getByRole('link', { name: 'Gérer les délégations' })).toHaveAttribute('href', '/compte?onglet=profil');
    // How to read a cell, « Par délégation » included.
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual(['Oui', 'Périmètre', 'Par délégation', 'Non']);
    expect(screen.getByText(/^Droit du Directeur, ouvert tant que sa délégation est active/u)).toBeVisible();
    // The matrix, grouped by theme, the Director's column set apart.
    const matrix = screen.getByRole('table', { name: 'Rôles et permissions' });
    expect(
      within(matrix.querySelector('thead')!)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Action', 'Développeur', 'Directeur Votre rôle', 'Responsable du recouvrement', 'Gestionnaire de créances']);
    expect([...matrix.querySelectorAll('th[scope="rowgroup"]')].map((cell) => cell.textContent)).toEqual([
      'Configuration',
      'Équipe et comptes',
      'Créanciers',
      'Dossiers',
      'Validations',
      'Pilotage et exports',
      'Facturation et RGPD',
    ]);
    const cells = (action: string) =>
      within(
        within(matrix)
          .getByRole('rowheader', { name: (name) => name.startsWith(action) })
          .closest('tr')!,
      )
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    // The Developer, with the rights of the Director (19/12/2026): every case read, handled but a Director's.
    expect(cells('Voir les dossiers')).toEqual(['Tous', 'Tous', 'Équipe et sans gestionnaire', 'Ses dossiers']);
    expect(cells('Traiter un dossier (relances, notes, appels)')).toEqual(['Tous', 'Ses dossiers', 'Équipe et sans gestionnaire', 'Ses dossiers']);
    expect(cells('Effacer les données d’un débiteur (RGPD)')).toEqual(['Oui', 'Oui', 'Non', 'Non']);
    expect(cells('Consulter les Paramètres techniques et le journal d’audit')).toEqual(['Oui', 'Oui', 'Non', 'Non']);
    expect(cells('Comptes bancaires des créanciers')).toEqual(['Oui', 'Oui', 'Par délégation', 'Non']);
    // The creditor, in its own space, not as a footnote.
    const creditor = within(await card('Le créancier, dans son espace'));
    expect(creditor.getByText('Ne voit que ses propres dossiers : le serveur filtre chaque réponse.')).toBeVisible();
    expect(creditor.getByText('Comptes de créanciers actifs : 1.')).toBeVisible();
    // Nothing to change here: no « Lecture seule », and the flat table of the catalogue is not drawn as well.
    expect(screen.queryByText('Lecture seule')).toBeNull();
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(await axeViolations(document.body)).toEqual([]);
  });
  it('shows the Developer the delegation as to the Director (19/12/2026), and the officer neither accounts nor delegations', async () => {
    const dev = openAs('dev', '/parametres/roles');
    const delegations = within(await card('Délégations du Directeur'));
    expect(
      within(await delegations.findByRole('list', { name: 'État de la délégation administrative' })).getByText('Responsable du recouvrement : active'),
    ).toBeVisible();
    expect(delegations.getByRole('link', { name: 'Gérer les délégations' })).toHaveAttribute('href', '/compte?onglet=profil');
    const roles = within(await card('Les rôles'));
    const tile = (name: string) => within(roles.getByRole('heading', { name, level: 3 }).closest('li')!);
    expect(await tile('Développeur').findByText('Un ou plusieurs comptes · 1 actif')).toBeVisible();
    // The accounts of the creditors are counted for him too.
    expect(tile('Créancier').getByText('Un ou plusieurs comptes par créancier · 1 actif')).toBeVisible();
    expect(screen.getByRole('columnheader', { name: 'Développeur Votre rôle' })).toBeVisible();
    dev.unmount();
    openAs('hb', '/parametres/roles');
    const officer = within(await card('Les rôles'));
    expect(officer.getAllByText('Un ou plusieurs comptes')).toHaveLength(3);
    expect(officer.queryByRole('link', { name: 'Comptes utilisateurs' })).toBeNull();
    expect(screen.queryByRole('list', { name: /^État de la délégation/u })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Gestionnaire de créances Votre rôle' })).toBeVisible();
    expect(screen.queryByText('Lecture seule')).toBeNull();
  });
  it('keeps technical settings for the Developer and the Director', async () => {
    openAs('cl', '/parametres/techniques');
    expect(await screen.findByText('Réservé au rôle Développeur')).toBeVisible();
    expect((await call('cl', '/settings/techniques')).status).toBe(403);
    expect((await call('cl', '/secrets')).status).toBe(403);
    expect((await call('cl', '/mailboxes')).status).toBe(403);
    expect((await call('ad', '/secrets')).status).toBe(200);
  });
  it('lays the technical hub in as many columns as groups, three at most, and its tables out of any inner scroll box', async () => {
    const hub = openAs('dev', '/parametres/techniques');
    const group = await screen.findByRole('region', { name: 'Sécurité et exploitation' });
    expect(group.parentElement?.style.getPropertyValue('--groups')).toBe('3');
    hub.unmount();
    openAs('dev', '/parametres/techniques/secrets');
    const secrets = await screen.findByRole('group', { name: 'Secrets enregistrés' });
    expect(secrets).toHaveAttribute('data-narrow-cards', 'wide');
    expect(secrets).not.toHaveAttribute('data-table-scroll');
  });
  it('never returns a secret value', async () => {
    const value = 'valeur-fictive-de-test';
    expect((await call('dev', '/secrets', { name: 'IA_API_KEY', value, rotation: '90' })).status).toBe(204);
    const body = await (await call('dev', '/secrets')).text();
    expect(body).toContain('IA_API_KEY');
    expect(body).not.toContain(value);
    expect(body).not.toMatch(/value|••/);
  });
  it('rotates a secret after confirmation', async () => {
    openAs('dev', '/parametres/techniques/secrets');
    await userEvent.click(await screen.findByRole('button', { name: 'Renouveler : TCX_API_CLIENT_SECRET' }));
    // The new value is created at the service, then pasted.
    await userEvent.click(screen.getByRole('button', { name: 'Renouveler' }));
    expect(await screen.findByText('Saisissez la valeur.')).toBeVisible();
    await userEvent.type(screen.getByLabelText('Nouvelle valeur de TCX_API_CLIENT_SECRET'), 'valeur-fictive');
    await userEvent.click(screen.getByRole('button', { name: 'Renouveler' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Renouveler la clé' }));
    expect(await screen.findByText('TCX_API_CLIENT_SECRET renouvelé.')).toBeVisible();
  });
  it('tests the key of Société Contacts, and no other', async () => {
    expect((await call('dev', '/secrets', { name: 'SOCIETE_CONTACTS_API_KEY', value: 'cle-fictive', rotation: 'MANUAL' })).status).toBe(204);
    openAs('dev', '/parametres/techniques/secrets');
    await userEvent.click(await screen.findByRole('button', { name: 'Tester : SOCIETE_CONTACTS_API_KEY' }));
    expect(await screen.findByText('Clé acceptée')).toBeVisible();
    expect(screen.getByText('testée à l’instant')).toBeVisible();
    expect(screen.getAllByRole('button', { name: /^Tester : / })).toHaveLength(1);
  });
  it('deletes a key once the Director revokes it', async () => {
    openAs('ad', '/parametres/techniques/secrets');
    await userEvent.click(await screen.findByRole('button', { name: 'Révoquer : TCX_API_CLIENT_SECRET' }));
    expect((await inDialog()).getByText(/supprimée de la liste/)).toBeVisible();
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Révoquer définitivement' }));
    expect(await screen.findByText('TCX_API_CLIENT_SECRET révoqué et supprimé.')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Renouveler : TCX_API_CLIENT_SECRET' })).toBeNull());
    expect(screen.queryByText('Révoqué')).toBeNull();
  });
  it('lists the keys not typed yet, revoked ones included, and saves one from its line', async () => {
    openAs('ad', '/parametres/techniques/secrets');
    await userEvent.click(await screen.findByRole('button', { name: 'Révoquer : TCX_API_CLIENT_SECRET' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Révoquer définitivement' }));
    // The revoked key comes back among the keys not typed, folded under the list (02/01/2027).
    await userEvent.click(await screen.findByRole('button', { name: /^Clés non saisies/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Saisir : TCX_API_CLIENT_SECRET' }));
    expect(screen.getByRole('combobox', { name: 'Nom' })).toHaveValue('TCX_API_CLIENT_SECRET');
    expect(screen.getByRole('option', { name: 'Enrichissement (service de la machine) · ENRICHMENT_API_KEY' })).toBeInTheDocument();
    expect(screen.getAllByText('Non saisie').length).toBeGreaterThan(0);
    // Never counted by the API: nothing says that a key was never used.
    expect(screen.queryByText(/utilisé jamais/)).toBeNull();
    expect(screen.getByText('Complète les fiches des débiteurs')).toBeVisible();
    await userEvent.type(screen.getByLabelText('Valeur'), 'valeur-fictive');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer dans le coffre' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Enregistrer dans le coffre' }));
    expect(await screen.findByRole('button', { name: 'Renouveler : TCX_API_CLIENT_SECRET' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Saisir : TCX_API_CLIENT_SECRET' })).toBeNull();
  });
  it('renews an internal key without any value', async () => {
    openAs('dev', '/parametres/techniques/secrets');
    const renew = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Renouveler : ACCESS_CODE_KEY' }));
      expect((await inDialog()).getByText('Clé interne')).toBeVisible();
      await userEvent.click((await inDialog()).getByRole('button', { name: 'Renouveler la clé' }));
    };
    expect(screen.queryByRole('button', { name: 'Révoquer : ACCESS_CODE_KEY' })).toBeNull();
    await renew();
    expect(await screen.findByText('ACCESS_CODE_KEY renouvelé.')).toBeVisible();
  });
  it('undoes its own change only, never that of someone else', async () => {
    openAs('ad', '/parametres/relances');
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Appels' }), '3');
    await userEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    expect(await screen.findByText(/» enregistré\./)).toBeVisible();
    const undo = await screen.findByRole('button', { name: 'Annuler' });
    expect((await call('ad', '/settings/firm/relances?version=1', { calls: '1' }, 'PUT')).status).toBe(204);
    await userEvent.click(undo);
    expect(await screen.findByText(/rien n’a été annulé/)).toBeVisible();
    expect(await (await call('ad', '/settings/firm/relances')).text()).toContain('"value":"1"');
  });
  it('reads each limit with its unit, smallest first', async () => {
    openAs('ad', '/parametres/relances');
    const calls = await screen.findByRole('combobox', { name: 'Appels' });
    expect(
      within(calls)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['1 par semaine', '2 par semaine', '3 par semaine']);
    expect(within(screen.getByRole('combobox', { name: 'Courriers' })).getAllByRole('option')[0]).toHaveTextContent('1 par mois');
    expect(calls).toHaveValue('2');
  });
  it('sets the hours day by day with a switch and two times, refuses an end before the start, and the agenda follows them (question 160)', async () => {
    openAs('ad', '/parametres/relances');
    // One row per day, the hours of calls then those of e-mails and SMS.
    expect(await screen.findByRole('table', { name: 'Plages horaires par jour' })).toBeVisible();
    expect(screen.getByLabelText('Début, Plages des appels, Samedi')).toHaveValue('09:00');
    const callEnd = screen.getByLabelText('Fin, Plages des appels, Samedi');
    expect(callEnd).toHaveValue('12:00');
    expect(screen.getByLabelText('Fin, Plages des e-mails et SMS, Samedi')).toHaveValue('19:00');
    // Closed, then open again with the usual hours.
    await userEvent.click(screen.getByRole('switch', { name: 'Plages des e-mails et SMS, Samedi : ouvert' }));
    expect(screen.queryByLabelText('Début, Plages des e-mails et SMS, Samedi')).toBeNull();
    expect(screen.getAllByText('Aucun envoi')).toHaveLength(1);
    await userEvent.click(screen.getByRole('switch', { name: 'Plages des e-mails et SMS, Samedi : ouvert' }));
    expect(screen.getByLabelText('Début, Plages des e-mails et SMS, Samedi')).toHaveValue('09:00');
    fireEvent.change(callEnd, { target: { value: '08:00' } });
    await userEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    expect(await screen.findByText('L’heure de fin doit suivre l’heure de début.')).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
    const { version } = (await (await call('ad', '/settings/firm/relances')).json()) as { version: number };
    expect((await call('ad', `/settings/firm/relances?version=${version}`, { 'call-sat': '09:00–17:00' }, 'PUT')).status).toBe(204);
    // Saturday 28/11/2026 at 15:00: inside the hours set.
    const planned = await call('cl', '/reminders', { caseId: 'demo', type: 'CALL', date: '2026-11-28', time: '15:00', title: 'x' });
    expect(((await planned.json()) as { limit: string | null }).limit).toBeNull();
  });
  it('does not overwrite what someone else has just saved in the section', async () => {
    openAs('ad', '/parametres/relances');
    const field = await screen.findByRole('combobox', { name: 'Appels' });
    const { version } = (await (await call('ad', '/settings/firm/relances')).json()) as { version: number };
    expect((await call('ad', `/settings/firm/relances?version=${version}`, { calls: '1' }, 'PUT')).status).toBe(204);
    await userEvent.selectOptions(field, '3');
    await userEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    expect(await screen.findByText(/vient d’être modifiée par quelqu’un d’autre/)).toBeVisible();
  });
});

describe('media kit', () => {
  it('is a page of Mon compte, no longer of Paramètres; its former address leads there (24/12/2026)', async () => {
    openAs('cl', '/parametres/kit');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mon compte' })).toBeVisible();
    expect(await screen.findByRole('tab', { name: 'Kit média', selected: true })).toBeVisible();
    cleanup();
    openAs('cl', '/parametres');
    expect(await screen.findByRole('heading', { level: 1, name: /Paramètres/u })).toBeVisible();
    expect(within(screen.getByRole('main')).queryByText('Kit média')).toBeNull();
  });

  it('offers the files of the kit of the firm, each one kept with Caddy for media.legarec.fr', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    openAs('cl', '/compte?onglet=kit-media');
    const previews = await screen.findAllByRole('img', { name: /, (couleur|négatif)$/ });
    for (const button of screen.getAllByRole('button', { name: /^PNG [^:]/ })) await userEvent.click(button);
    await userEvent.click(screen.getByRole('button', { name: 'Télécharger le kit (.zip)' }));
    // The folder of the copy, listed without loading it.
    const kept = Object.keys(import.meta.glob('../../../../../infra/media/marque/*')).map((path) => `https://media.legarec.fr/marque/${path.split('/').pop()}`);
    expect(kept).toHaveLength(13);
    // The vertical logo is still kept with Caddy, but no longer offered (11/12/2026).
    const offered = kept.filter((url) => !url.includes('logo-vertical'));
    expect(offered).toHaveLength(9);
    expect(opened.mock.calls.map(([url]) => url).sort()).toEqual(offered.sort());
    expect(previews.map((image) => image.getAttribute('src')).every((src) => kept.includes(src ?? ''))).toBe(true);
    expect(screen.queryByRole('button', { name: /^(SVG|PDF)/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Inter ·|Bleu nuit/);
    expect(await axeViolations(screen.getByRole('main'))).toEqual([]);
    opened.mockRestore();
  });

  it('offers the adaptive icon alone, as the portals serve it at their root (12/12/2026)', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    openAs('cl', '/compte?onglet=kit-media');
    const card = (await screen.findByRole('heading', { name: 'Icône adaptative' })).closest('section') ?? document.body;
    const buttons = within(card as HTMLElement).getAllByRole('button', { name: /^PNG : / });
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0]!);
    // The file of packages/ui/src/marque that vite-icons.ts serves, listed without loading it.
    const served = Object.keys(import.meta.glob('../../../../../packages/ui/src/marque/icon-maskable-512.png')).map(
      (path) => `${window.location.origin}/${path.split('/').pop()}`,
    );
    expect(served).toHaveLength(1);
    expect(opened.mock.calls.map(([url]) => url)).toEqual(served);
    const previews = within(card as HTMLElement).getAllByRole('img');
    expect(previews.map((image) => `${window.location.origin}${image.getAttribute('src') ?? ''}`)).toEqual(served);
    expect(screen.queryByText('Favicon')).toBeNull();
    opened.mockRestore();
  });
});

describe('firm identity', () => {
  it('belongs to the Director alone, with valid values, a confirmation and no value in the journal', async () => {
    // Example IBAN of the international standard, not a real account.
    const iban = 'GB82 WEST 1234 5698 7654 32';
    expect((await call('cl', '/settings/firm/cabinet?version=0', { iban }, 'PUT')).status).toBe(403);
    expect((await call('ad', '/settings/firm/cabinet?version=0', { iban: 'GB82 WEST 1234 5698 7654 33' }, 'PUT')).status).toBe(422);
    openAs('ad', '/parametres/cabinet');
    const field = await screen.findByLabelText('IBAN du compte dédié');
    await userEvent.clear(field);
    await userEvent.type(field, 'GB00');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Cet IBAN n’est pas valide.')).toBeVisible();
    await userEvent.clear(field);
    await userEvent.type(field, iban);
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Enregistrer ces identifiants' }));
    expect(await screen.findByText('« Cabinet » enregistré.')).toBeVisible();
    const journal = await (await call('ad', '/settings/techniques/audit')).text();
    expect(journal).toContain('Identifiants du cabinet modifiés : iban');
    expect(journal).not.toContain('WEST');
  });
  it('fills the legal notices from the SIREN, keeping the capital typed (05/12/2026)', async () => {
    openAs('ad', '/parametres/cabinet');
    const legal = within((await screen.findByRole('heading', { name: 'Mentions légales' })).closest('section') ?? document.body);
    expect(legal.getByText(/Saisissez le SIREN du cabinet/)).toBeVisible();
    await userEvent.type(screen.getByLabelText('SIREN'), '512384920');
    const form = screen.getByLabelText('Forme juridique et capital');
    await userEvent.clear(form);
    await userEvent.type(form, 'SARL au capital de 5 000 €');
    await userEvent.type(screen.getByLabelText('Directeur de la publication'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Remplir depuis le SIREN' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre dans les mentions légales : Batiplus' }));
    expect(screen.getByLabelText('Forme juridique et capital')).toHaveValue('SAS au capital de 5 000 €');
    expect(screen.getByLabelText('Capital et RCS')).toHaveValue('RCS Amiens 512 384 920');
    expect(screen.getByLabelText('Directeur de la publication')).toHaveValue('Paul Leroux, Président');
    expect(screen.getByLabelText('Hébergeur')).toHaveValue('');
  });
  it('finds the host by its name, and fills its address; its phone apart (05/12/2026)', async () => {
    openAs('ad', '/parametres/cabinet');
    await userEvent.type(await screen.findByLabelText('Hébergeur'), 'ovh');
    await userEvent.click(await screen.findByRole('option', { name: /OVH/ }));
    expect(screen.getByLabelText('Hébergeur')).toHaveValue('OVH');
    expect(screen.getAllByLabelText('Numéro et voie').map((input) => (input as HTMLInputElement).value)).toContain('2 Rue Kellermann');
    // A phone field with its country (17/12/2026): France first, the number beside its flag and its indicative (24/12/2026).
    const phone = screen.getByRole('textbox', { name: 'Téléphone de l’hébergeur' });
    expect(phone).toHaveAccessibleDescription('Pour un numéro à l’étranger, choisissez d’abord son pays.');
    await userEvent.type(phone, '1007');
    // Checked against the numbering plan of its country, in the browser (05/12/2026): refused at saving.
    await userEvent.click(screen.getAllByRole('button', { name: 'Enregistrer' })[0]!);
    expect(await screen.findByText(/Numéro inconnu du plan de numérotation/)).toBeVisible();
    await userEvent.clear(phone);
    await userEvent.type(phone, '0972101007');
    expect(phone).toHaveValue('09 72 10 10 07');
    expect(screen.getByText('Numéro vérifié · France')).toBeVisible();
    await userEvent.clear(phone);
    await userEvent.type(phone, '+35312345678');
    // Shown as it is said in its country, and kept as the firm writes it: « +353 1 234 5678 ».
    expect(phone).toHaveValue('(01) 234 5678');
    expect(screen.getByRole('button', { name: 'Irlande, +353' })).toBeVisible();
    expect(screen.getByText('Numéro vérifié · Irlande')).toBeVisible();
  });
  it('is typed with fields of its own: register, address, IBAN as a RIB, hours (03/12/2026)', async () => {
    openAs('ad', '/parametres/cabinet');
    // The SIREN fills the name, the head office and the VAT number from the Sirene register.
    await userEvent.type(await screen.findByLabelText('SIREN'), '512384920');
    await userEvent.click(await screen.findByRole('button', { name: 'Chercher dans le répertoire Sirene' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre les informations de Batiplus' }));
    expect(screen.getByLabelText('Raison sociale')).toHaveValue('BATIPLUS');
    expect(screen.getAllByLabelText('Code postal')[0]).toHaveValue('80000');
    expect(screen.getByLabelText('N° de TVA intracommunautaire')).toHaveValue('FR 40 512 384 920');
    expect(screen.getByText('Conforme au SIREN')).toBeVisible();
    // And what is still to be typed of the legal notices and of the account; never the share capital (03/12/2026).
    expect(screen.getByLabelText('Forme juridique et capital')).toHaveValue('SAS au capital de [MONTANT DU CAPITAL] €');
    expect(screen.getByLabelText('Capital et RCS')).toHaveValue('RCS Amiens 512 384 920');
    expect(screen.getByLabelText('Directeur de la publication')).toHaveValue('Paul Leroux, Président');
    expect(screen.getByLabelText('Titulaire du compte')).toHaveValue('BATIPLUS');
    expect(screen.getByLabelText('Ordre des chèques')).toHaveValue('BATIPLUS');
    expect(screen.getByLabelText('Hébergeur')).toHaveValue('');
    // The IBAN is grouped by 4, checked, and read as a RIB.
    await userEvent.type(screen.getByLabelText('IBAN du compte dédié'), 'fr7630006000011234567890189');
    expect(screen.getByLabelText('IBAN du compte dédié')).toHaveValue('FR76 3000 6000 0112 3456 7890 189');
    const rib = screen.getByLabelText('Relevé d’identité bancaire');
    expect(rib).toHaveTextContent('Banque30006');
    expect(rib).toHaveTextContent('Clé RIB89');
    await userEvent.type(screen.getByLabelText('BIC'), 'deutdeff');
    expect(screen.getByText('Pays du BIC (DE) différent de celui de l’IBAN (FR)')).toBeVisible();
    // The hours: two days and two times, printed as the letters print them; closing before opening is refused.
    await userEvent.selectOptions(screen.getByLabelText('Au'), 'Samedi');
    expect(screen.getByText('Affiché : Lundi au samedi, 9 h – 19 h')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Fermeture'), { target: { value: '08:30' } });
    expect(screen.getByText('Affiché : Lundi au samedi, 9 h – 8 h 30')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('L’heure de fermeture doit suivre l’heure d’ouverture.')).toBeVisible();
  });
  it('is locked for the delegate', async () => {
    openAs('cl', '/parametres/cabinet');
    expect(await screen.findByLabelText('IBAN du compte dédié')).toBeDisabled();
    expect(screen.getByLabelText('Téléphone du service')).toBeEnabled();
  });
});

describe('API keys', () => {
  it('leads to the documentation, creates a key, shows it once, then revokes it after a confirmation', async () => {
    openAs('dev', '/parametres/techniques/integrations');
    expect(await screen.findByRole('button', { name: 'Révoquer : Logiciel comptable' })).toBeVisible();
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    await userEvent.click(await screen.findByRole('button', { name: /Voir la documentation/ }));
    expect(opened.mock.calls[0]?.[0]).toBe('https://api.legarec.fr/docs');
    opened.mockRestore();
    await userEvent.click(screen.getByRole('button', { name: 'Créer une clé d’API' }));
    await userEvent.click(screen.getByRole('button', { name: 'Créer la clé' }));
    expect(await screen.findByText(/^Saisissez un nom/)).toBeVisible();
    await userEvent.type(screen.getByLabelText('Nom de la clé'), 'Tableur');
    await userEvent.selectOptions(screen.getByLabelText('Durée'), '1 an');
    await userEvent.click(screen.getByRole('button', { name: 'Créer la clé' }));
    const dialog = await inDialog();
    expect(dialog.getByText('1 an')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Créer la clé' }));
    const key = (await screen.findByTestId('issued-key')).textContent;
    expect(key).toMatch(/^lga_[\w-]{43}$/u);
    await userEvent.click(screen.getByRole('button', { name: 'Masquer définitivement' }));
    expect(screen.queryByText(key)).toBeNull();
    expect(await (await call('dev', '/api-keys')).text()).not.toContain(key);
    await userEvent.click(await screen.findByRole('button', { name: 'Révoquer : Tableur' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Révoquer définitivement' }));
    expect(await screen.findByText('Tableur révoquée.')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Révoquer : Tableur' })).toBeNull());
    expect(await axeViolations(document.body)).toEqual([]);
  });
  it('are closed to the other roles', async () => {
    expect((await call('cl', '/api-keys')).status).toBe(403);
    expect((await call('hb', '/api-keys', { name: 'x', days: '90' })).status).toBe(403);
  });
});

describe('service accounts', () => {
  it('creates an account for n8n, shows its token once, then renews and revokes it after a confirmation', async () => {
    openAs('dev', '/parametres/techniques/integrations');
    expect(await screen.findByRole('cell', { name: /^n8n/ })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Créer un compte de service' }));
    await userEvent.click(screen.getByRole('button', { name: 'Créer le compte' }));
    expect(await screen.findByText('Saisissez un nom.')).toBeVisible();
    await userEvent.type(screen.getByLabelText('Nom'), 'Rapports n8n');
    await userEvent.click(screen.getByRole('button', { name: 'Créer le compte' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Contrôle de la connexion')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Créer le compte' }));
    const token = (await screen.findByTestId('issued-token')).textContent;
    expect(token).toMatch(/^lgs_[\w-]{43}$/u);
    await userEvent.click(screen.getByRole('button', { name: 'Masquer définitivement' }));
    expect(screen.queryByText(token)).toBeNull();
    expect(await (await call('dev', '/service-accounts')).text()).not.toContain(token);
    await userEvent.click(await screen.findByRole('button', { name: 'Renouveler le jeton : Rapports n8n' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Renouveler le jeton' }));
    expect((await screen.findByTestId('issued-token')).textContent).not.toBe(token);
    await userEvent.click(screen.getByRole('button', { name: 'Révoquer : Rapports n8n' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Révoquer définitivement' }));
    expect(await screen.findByText('Rapports n8n révoqué.')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Révoquer : Rapports n8n' })).toBeNull());
    expect(await axeViolations(document.body)).toEqual([]);
  });
  it('is closed to the other roles', async () => {
    expect((await call('cl', '/service-accounts')).status).toBe(403);
    expect((await call('hb', '/service-accounts', { name: 'x', scopes: ['STATUS'] })).status).toBe(403);
  });
});

describe('mailboxes', () => {
  it('shows a new password only once', async () => {
    openAs('dev', '/parametres/techniques/boites');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : hb@legarec.fr' }));
    await userEvent.click(screen.getByRole('button', { name: 'Changer le mot de passe' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Changer le mot de passe' }));
    const password = (await screen.findByTestId('issued-password')).textContent;
    expect(password).toHaveLength(16);
    await userEvent.click(screen.getByRole('button', { name: 'Masquer définitivement' }));
    expect(screen.queryByText(password)).toBeNull();
    expect(await (await call('dev', '/mailboxes')).text()).not.toContain(password);
    // In his own name since 19/12/2026.
    // In the page: the top bar names her too (20/12/2026).
    expect(await within(screen.getByRole('main')).findByText(/Nora PETIT/)).toBeVisible();
    expect(screen.queryByText(/pour le compte de/)).toBeNull();
  });
  it('sums up the mailboxes, without a list of those to watch (13/12/2026)', async () => {
    openAs('dev', '/parametres/techniques/boites');
    await showStatistics();
    const summary = await screen.findByRole('region', { name: 'Synthèse des boîtes' });
    expect(within(summary).getByText('7')).toBeVisible();
    expect(within(summary).getByText('6 / 7')).toBeVisible();
    expect(screen.queryByText(/à surveiller/)).toBeNull();
    expect(screen.getByRole('progressbar', { name: /hb@|640 Mo sur 5 Go \(13 %\)/ })).toBeInTheDocument();
  });
  it('protects the shared mailbox', async () => {
    openAs('dev', '/parametres/techniques/boites');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : recouvrement@legarec.fr' }));
    expect(await screen.findByText(/Boîte protégée/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Supprimer la boîte' })).toBeNull();
    expect((await call('dev', '/mailboxes/b1/password', {})).status).toBe(403);
  });
  it('never deletes the mailbox of a collaborator still active, and says why (10/12/2026)', async () => {
    openAs('dev', '/parametres/techniques/boites');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : tg@legarec.fr' }));
    expect(screen.getByText(/désactivez d’abord son compte dans Équipe/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Supprimer la boîte/ })).toBeNull();
    expect((await call('dev', '/mailboxes/b3/remove', { address: 'tg@legarec.fr' })).status).toBe(409);
  });
  it('deletes the mailbox of a collaborator who left, once its whole address is typed', async () => {
    openAs('dev', '/parametres/techniques/boites');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : lp@legarec.fr' }));
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la boîte' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText(/tous ses messages, effacés définitivement/)).toBeVisible();
    const confirmButton = dialog.getByRole('button', { name: 'Supprimer la boîte' });
    expect(confirmButton).toBeDisabled();
    await userEvent.type(dialog.getByLabelText(/Adresse complète de la boîte/), 'lp@legarec.fr');
    await userEvent.click(confirmButton);
    expect(await screen.findByText('Suppression demandée à OVH.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Gérer : lp@legarec.fr' })).toBeNull();
  });
  it('says in French why a mailbox is refused, and offers no collaborator twice', async () => {
    openAs('dev', '/parametres/techniques/boites');
    await userEvent.click(await screen.findByRole('button', { name: /Créer une boîte/ }));
    // In a window over the page (19/12/2026), the address field first.
    const window = screen.getByRole('dialog', { name: 'Créer une boîte' });
    expect(within(window).getByLabelText(/^Adresse/)).toHaveFocus();
    const holder = within(window).getByLabelText(/Collaborateur/);
    expect(within(holder).queryByRole('option', { name: /Lucas/ })).toBeNull();
    server.use(http.post('/api/mailboxes', () => HttpResponse.json({ code: 'HOLDER_HAS_MAILBOX' }, { status: 409 })));
    await userEvent.type(screen.getByLabelText(/^Adresse/), 'nf');
    await userEvent.selectOptions(holder, 'nf');
    await userEvent.click(screen.getByRole('button', { name: 'Créer la boîte' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Créer la boîte' }));
    expect(await screen.findByText('Ce collaborateur a déjà une boîte : une seule boîte nominative par collaborateur.')).toBeVisible();
  });
  it('asks the Developer for a mailbox when a collaborator is invited', async () => {
    const person = { firstName: 'Ana', lastName: 'Costa' };
    expect((await call('cl', '/members', { ...person, role: 'CLAIMS_OFFICER', email: 'ac@legarec.fr' })).status).toBe(204);
    expect((await call('cl', '/members', { ...person, role: 'CREDITOR', email: 'a@exemple.fr', creditorId: 'md' })).status).toBe(204);
    openAs('dev', '/parametres/techniques/boites');
    await userEvent.click(await screen.findByRole('button', { name: 'Créer la boîte ac@legarec.fr' }));
    const dialog = await inDialog();
    expect(dialog.getByText('5 Go')).toBeVisible();
    expect(dialog.getByText('Camille LAURENT')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Créer la boîte' }));
    expect((await screen.findByTestId('issued-password')).textContent).toHaveLength(16);
    expect(screen.queryByText('Demandes de boîte')).toBeNull();
  });
  it('keeps reserved addresses and the request as the only source of a new mailbox', async () => {
    const person = { firstName: 'Ana', lastName: 'Costa', role: 'CLAIMS_OFFICER' };
    for (const email of ['Recouvrement@legarec.fr', 'dpo@legarec.fr', 'x@exemple.fr'])
      expect((await call('cl', '/members', { ...person, email })).status).toBe(422);
    const box = { holderId: null, sizeMb: 5000 };
    expect((await call('dev', '/mailboxes', { ...box, local: 'Recouvrement' })).status).toBe(422);
    expect((await call('dev', '/mailboxes', { ...box, local: 'recouvrement' })).status).toBe(422);
    expect((await call('dev', '/mailboxes', { ...box, local: 'nouvelle', sizeMb: 999999 })).status).toBe(422);
    expect((await call('dev', '/mailboxes', { ...box, local: 'nouvelle', requestId: 'perdue' })).status).toBe(409);
    expect((await call('cl', '/members', { ...person, email: 'AC@legarec.fr' })).status).toBe(204);
    // Out of the reserved addresses since 07/12/2026, at the request of the firm.
    expect((await call('cl', '/members', { ...person, firstName: 'Léa', email: 'administratif@legarec.fr' })).status).toBe(204);
    const asked = ((await (await call('dev', '/mailboxes')).json()) as { requests: { id: string }[] }).requests[0];
    // The address sent by the screen is ignored: the one of the request is created.
    expect((await call('dev', '/mailboxes', { ...box, local: 'autre', requestId: asked?.id })).status).toBe(200);
    const boxes = await (await call('dev', '/mailboxes')).text();
    expect(boxes).toContain('ac@legarec.fr');
    expect(boxes).not.toContain('autre@legarec.fr');
  });
  it('closes the mailbox request of a cancelled invitation', async () => {
    const person = { firstName: 'Ana', lastName: 'Costa', role: 'CLAIMS_OFFICER', email: 'ac@legarec.fr' };
    expect((await call('cl', '/members', person)).status).toBe(204);
    const { members } = (await (await call('cl', '/members')).json()) as { members: { id: string; email: string }[] };
    const id = members.find((item) => item.email === 'ac@legarec.fr')?.id;
    expect((await call('cl', `/members/${id}`, undefined, 'DELETE')).status).toBe(204);
    expect(((await (await call('dev', '/mailboxes')).json()) as { requests: unknown[] }).requests).toEqual([]);
  });
  it('runs the departure steps in order, each one confirmed', async () => {
    openAs('ad', '/parametres/techniques/boites');
    await userEvent.click(await screen.findByRole('button', { name: 'Gérer : tg@legarec.fr' }));
    // One titled block per subject (11/12/2026).
    for (const title of ['État de la boîte', 'Redirections', 'Réponse automatique', 'Départ du collaborateur', 'Suppression'])
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copier l’adresse' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Lancer l’étape : Rediriger/ })).toBeDisabled();
    for (const [step, confirmLabel] of [
      [/Changer le mot de passe/, 'Changer le mot de passe'],
      [/réponse automatique de départ/, 'Enregistrer la réponse'],
      [/Rediriger vers/, 'Créer la redirection'],
    ] as const) {
      await userEvent.click(screen.getByRole('button', { name: new RegExp(`Lancer l’étape : .*${step.source}`) }));
      await userEvent.click((await inDialog()).getByRole('button', { name: confirmLabel }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    }
    expect(screen.getAllByText('Fait')).toHaveLength(3);
  });
});

describe('Paramètres › Assistant IA', () => {
  const catalogue = firmGroups()
    .flatMap((group) => group.items)
    .find((item) => item.id === 'ia')!;
  const labelsOf = (block: string) => catalogue.blocks.find((item) => item.id === block)!.fields.map((field) => field.label);
  const state = () => screen.findByRole('region', { name: 'État de l’assistant' });

  it('tells the Director whether the assistant runs, its provider, the features on and the month against the budget', async () => {
    openAs('ad', '/parametres/ia');
    await showStatistics();
    const box = within(await state());
    expect(await box.findByText('Coupé')).toBeVisible();
    expect(box.getByText('Aucune donnée n’est envoyée')).toBeVisible();
    expect(await box.findByText('À régler')).toBeVisible();
    expect(box.getByText('Adresse, modèles et prix à compléter')).toBeVisible();
    expect(box.getByText('5 sur 14')).toBeVisible();
    expect(await box.findByText(figureText('16 %'))).toBeVisible();
    // A key figure, without its cents (05/12/2026); the card of the budget keeps them.
    expect(box.getByText('6 € consommés sur 40 €')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Choisis dans Paramètres techniques › Assistant IA' })).toHaveAttribute('href', '/parametres/techniques/assistant');
    expect(await axeViolations(document.body)).toEqual([]);
  });
  it('says « En service » as the API does once the provider is set and switched on', async () => {
    const body = { enabled: true, provider: 'Anthropic', fast: 'modele-rapide', advanced: 'modele-avance', 'price-input': '0,40', 'price-output': '1,60' };
    expect((await call('ad', '/settings/techniques/assistant?version=0', body, 'PUT')).status).toBe(204);
    openAs('ad', '/parametres/ia');
    await showStatistics();
    const box = within(await state());
    expect(await box.findByText('En service')).toBeVisible();
    expect(box.getByText('Pour les fonctions activées')).toBeVisible();
    expect(await box.findByText('Réglé')).toBeVisible();
    expect(box.getByText('Anthropic')).toBeVisible();
  });
  it('groups every feature, in the order of the settings, each group with how many are on', async () => {
    openAs('ad', '/parametres/ia');
    const groups = ['Appels, e-mails et SMS', 'Dossiers', 'Imports et recherche', 'Rapports'];
    const regions = await Promise.all(groups.map((name) => screen.findByRole('region', { name })));
    expect(
      regions.flatMap((region) =>
        within(region)
          .getAllByRole('switch')
          .map((item) => item.getAttribute('aria-label')),
      ),
    ).toEqual(labelsOf('features'));
    const files = within(regions[1]!);
    expect(files.getByText('1 activée sur 4')).toBeVisible();
    expect(screen.getByText('5 activées sur 14')).toBeVisible();
    // What is shown follows the form, saved or not.
    await userEvent.click(files.getByRole('switch', { name: 'Synthèse refaite automatiquement' }));
    expect(files.getByText('2 activées sur 4')).toBeVisible();
    expect(screen.getByText('6 activées sur 14')).toBeVisible();
    await showStatistics();
    expect(within(await state()).getByText('6 sur 14')).toBeVisible();
    expect(screen.getByText(/Modifications non enregistrées dans/)).toBeVisible();
  });
  it('lists the guards as rules that always apply, never as switches', async () => {
    openAs('ad', '/parametres/ia');
    expect(await screen.findByText('Toujours actifs')).toBeVisible();
    for (const label of labelsOf('guards')) {
      expect(screen.getByText(label)).toBeVisible();
      expect(screen.queryByRole('switch', { name: label })).toBeNull();
    }
  });
  it('shows the features and the budget to an officer, without what only the Director and the Developer read', async () => {
    openAs('hb', '/parametres/ia');
    await showStatistics();
    const box = within(await state());
    expect(box.getByText('5 sur 14')).toBeVisible();
    expect(box.getByText(figureText('40 €'))).toBeVisible();
    expect(box.queryByText('Service')).toBeNull();
    expect(box.queryByRole('link')).toBeNull();
    expect(screen.getByText('Choisis dans Paramètres techniques › Assistant IA')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Choisis dans Paramètres techniques › Assistant IA' })).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe('journal of the assistant', () => {
  it('shows each suggestion with its case, its colleague and its decision to the Director, a page at a time', async () => {
    openAs('ad', '/parametres/ia');
    const table = await screen.findByRole('table', { name: 'Journal de l’IA' });
    expect(within(table).getByText('DOS-2026-0142')).toBeVisible();
    expect(within(table).getAllByText('Synthèse du dossier')).toHaveLength(6);
    expect(within(table).getByText('Signalée')).toBeVisible();
    // The day and the hour on one line.
    expect(within(table).getByText('23/11/2026 10:42').textContent).toBe('23/11/2026 10:42');
    // The last 30 days in the words of the mockup, one badge each.
    const days = screen.getByRole('list', { name: '30 derniers jours :' });
    expect(
      within(days)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['40 % acceptées telles quelles', '40 % modifiées', '20 % ignorées', '1 signalement']);
    // One card per suggestion when the card is narrow, and no inner scroll box.
    const box = screen.getByRole('group', { name: 'Journal de l’IA' });
    expect(box).toHaveAttribute('data-narrow-cards', 'wide');
    expect(box).not.toHaveAttribute('data-table-scroll');
    expect(screen.getByRole('navigation', { name: 'Pages du journal de l’IA' })).toHaveTextContent('1–6 sur 6 suggestions');
    expect(await axeViolations(document.body)).toEqual([]);
  });
  it('gives the Developer the cases, as the Director (19/12/2026)', async () => {
    openAs('dev', '/parametres/ia');
    const table = await screen.findByRole('table', { name: 'Journal de l’IA' });
    expect((await within(table).findAllByText(/DOS-2026/)).length).toBeGreaterThan(0);
    // In the file too.
    const file = await (await call('dev', '/ai/journal/export?format=csv')).text();
    expect(file).toMatch(/DOS-2026/u);
  });
  it('is refused to the other roles, on the screen and by the API', async () => {
    openAs('hb', '/parametres/ia');
    expect(await screen.findByText('Le journal de l’IA est réservé au Directeur et au Développeur.')).toBeVisible();
    expect(screen.queryByRole('table', { name: 'Journal de l’IA' })).toBeNull();
    for (const who of ['hb', 'cl']) for (const path of ['/ai/journal', '/ai/journal/export']) expect((await call(who, path)).status).toBe(403);
    expect(screen.queryByRole('button', { name: 'Exporter le journal' })).toBeNull();
  });
  it('takes the budget as an amount in euros, with what the month has cost beside it', async () => {
    openAs('ad', '/parametres/ia');
    expect(await screen.findByText('6.40 € consommés ce mois sur 40 € (16 %).')).toBeVisible();
    const budget = screen.getByRole('textbox', { name: 'Budget mensuel' });
    expect(budget).toHaveValue('40');
    await userEvent.clear(budget);
    await userEvent.type(budget, '7');
    expect(await screen.findByText('6.40 € consommés ce mois sur 7 € (91 %) : seuil d’alerte atteint.')).toBeVisible();
    // The figures of the assistant say it too, on request as on every page (30/12/2026).
    expect(screen.queryByRole('region', { name: 'État de l’assistant' })).toBeNull();
    await showStatistics();
    expect(within(await screen.findByRole('region', { name: 'État de l’assistant' })).getByText(figureText('91 %'))).toBeVisible();
    await userEvent.clear(budget);
    await userEvent.type(budget, '5,');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findAllByText('Saisissez un montant en euros, par exemple 40.')).not.toHaveLength(0);
  });
  it('says when it is empty, and offers to try again after an error', async () => {
    const empty = {
      items: [],
      page: 1,
      pageSize: 25,
      total: 0,
      last30Days: { suggested: 0, accepted: 0, modified: 0, ignored: 0, reported: 0 },
      monthSpentMicro: 0,
    };
    server.use(http.get('/api/ai/journal', () => HttpResponse.json({ code: 'INTERNAL' }, { status: 500 })));
    openAs('ad', '/parametres/ia');
    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeVisible();
    server.use(http.get('/api/ai/journal', () => HttpResponse.json(empty)));
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Aucune suggestion pour le moment')).toBeVisible();
    // Nothing to export.
    expect(screen.queryByRole('button', { name: 'Exporter le journal' })).toBeNull();
  });
});

describe('GDPR registry', () => {
  it('shows the retention periods and the anonymization as fixed', async () => {
    openAs('cl', '/parametres/rgpd');
    expect((await screen.findAllByText('5 ans après clôture')).length).toBe(2);
    expect(screen.queryByRole('textbox', { name: 'Dossiers soldés' })).toBeNull();
    expect(screen.getByRole('switch', { name: /Anonymisation automatique/ })).toHaveAttribute('data-locked', 'true');
    await call('cl', '/settings/firm/rgpd?version=0', { settled: '1 an', g2: false }, 'PUT');
    const { blocks } = (await (await call('cl', '/settings/firm/rgpd')).json()) as { blocks: { fields: { id: string; value: string; checked: boolean }[] }[] };
    const fields = blocks.flatMap((item) => item.fields);
    expect(fields.find((field) => field.id === 'settled')?.value).toBe('5 ans après clôture');
    expect(fields.find((field) => field.id === 'g2')?.checked).toBe(true);
  });
  it('belongs to the Director and the administrative delegate', async () => {
    openAs('cl', '/parametres/rgpd');
    expect(await screen.findByText('Registre des demandes')).toBeVisible();
    // Every request shown whole: no inner scroll box, one card per row when the card is narrow.
    const registry = await screen.findByRole('group', { name: 'Registre des demandes' });
    expect(registry).toHaveAttribute('data-narrow-cards', 'wide');
    expect(registry).not.toHaveAttribute('data-table-scroll');
    expect(await screen.findByText(/2 demandes en cours/)).toBeVisible();
    expect((await call('hb', '/gdpr/requests')).status).toBe(403);
    // The Developer keeps it too, with the administrative delegation (question 275).
    expect((await call('dev', '/gdpr/requests')).status).toBe(200);
  });
  it('records a request only on a readable case', async () => {
    expect((await call('hb', '/gdpr/requests', { caseId: 'meunier', kind: 'ACCESS', origin: 'Courrier' })).status).toBe(404);
    expect((await call('cl', '/gdpr/requests', { caseId: 'demo', kind: 'ERASURE', origin: 'Courrier' })).status).toBe(204);
    const { items } = (await (await call('ad', '/gdpr/requests')).json()) as { items: unknown[] };
    expect(items).toHaveLength(3);
  });
  it('offers the erasure on an erasure request only, to the Director and the Developer (question 248, 19/12/2026)', async () => {
    expect((await call('cl', '/gdpr/requests', { caseId: 'demo', kind: 'ERASURE', origin: 'Courrier' })).status).toBe(204);
    for (const account of ['hb', 'cl']) expect((await call(account, '/gdpr/requests/g3/erasure')).status).toBe(403);
    expect((await call('ad', '/gdpr/requests/g1/erasure')).status).toBe(404);
    // The manager keeps the registry, without the button.
    openAs('cl', '/parametres/rgpd');
    expect(await screen.findByText(/3 demandes en cours/)).toBeVisible();
    expect(screen.getAllByRole('button', { name: /^Exporter les données/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Effacer les données/ })).toBeNull();
  });
  it('erases after a recap of what goes and what stays, then marks the request as answered', async () => {
    expect((await call('cl', '/gdpr/requests', { caseId: 'demo', kind: 'ERASURE', origin: 'Courrier' })).status).toBe(204);
    openAs('ad', '/parametres/rgpd');
    await userEvent.click(await screen.findByRole('button', { name: /^Effacer les données/ }));
    const dialog = await inDialog();
    expect(dialog.getByText('Effacer les données de ce débiteur ?')).toBeVisible();
    expect(dialog.getByText('1 dossier')).toBeVisible();
    expect(dialog.getByText(/^Nom, adresses, téléphones/)).toBeVisible();
    expect(dialog.getByText('Conservé 10 ans (obligation légale)')).toBeVisible();
    expect(dialog.getByText(/^Quittances, factures, paiements/)).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
    const erase = dialog.getByRole('button', { name: 'Effacer les données' });
    expect(erase).toBeDisabled();
    await userEvent.click(dialog.getByRole('checkbox', { name: /J’ai vérifié que la demande vient bien de ce débiteur/ }));
    await userEvent.click(erase);
    expect(await screen.findByText('Données effacées : 1 dossier anonymisé, demande traitée.')).toBeVisible();
    expect(await screen.findByText('Débiteur anonymisé')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Effacer les données/ })).toBeNull();
  });
  it('says why an erasure must wait, without asking to confirm it', async () => {
    expect((await call('cl', '/gdpr/requests', { caseId: 'meunier', kind: 'ERASURE', origin: 'Courrier' })).status).toBe(204);
    openAs('ad', '/parametres/rgpd');
    await userEvent.click(await screen.findByRole('button', { name: /^Effacer les données/ }));
    const window = within(await screen.findByRole('dialog', { name: 'Effacement impossible pour l’instant' }));
    expect(window.getByText(/^Un dossier de ce débiteur est encore ouvert\./)).toBeVisible();
    expect(window.getByRole('link', { name: 'Ouvrir le dossier' })).toHaveAttribute('href', '/debiteurs/meunier');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
    await userEvent.click(window.getByRole('button', { name: 'Compris' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('erases nothing when the situation has changed since the recap', async () => {
    expect((await call('cl', '/gdpr/requests', { caseId: 'demo', kind: 'ERASURE', origin: 'Courrier' })).status).toBe(204);
    openAs('ad', '/parametres/rgpd');
    await userEvent.click(await screen.findByRole('button', { name: /^Effacer les données/ }));
    const dialog = await inDialog();
    server.use(http.post('/api/gdpr/requests/:id/erasure', () => HttpResponse.json({ code: 'CHANGED' }, { status: 409 })));
    await userEvent.click(dialog.getByRole('checkbox', { name: /J’ai vérifié/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Effacer les données' }));
    expect(await screen.findByText(/La situation du débiteur a changé : rien n’a été effacé/)).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });
});

describe('templates', () => {
  const item = (id: string) => TEMPLATE_CATALOGUE.find((entry) => entry.id === id)!;
  const letter = item('demeure');
  /** The zones of the catalogue, the letter followed by some more words: what the checks accept. */
  const good = { ...catalogueZones(letter), corps: `${catalogueZones(letter).corps}\n\nNous restons à votre disposition.` };
  const labels = (zones: Record<string, string>, template = letter) =>
    checkTextTemplate(specOf(template), zones).checks.map((check) => `${check.level} ${check.label}`);
  const more = (extra: string) => ({ ...good, corps: `${good.corps}\n${extra}` });
  const line = good.corps.split('\n').length + 1;
  it('accepts the words of the catalogue, and those the firm adds', () => {
    for (const entry of TEMPLATE_CATALOGUE) expect(checkTextTemplate(specOf(entry), catalogueZones(entry)).accepted, entry.id).toBe(true);
    expect(checkTextTemplate(specOf(letter), good).accepted).toBe(true);
  });
  // Text only since the end of Handlebars (15/12/2026): neither HTML, nor condition, nor loop; the zone and the line named.
  it.each([
    ['{{debiteur.raison_social}}', `ERROR Champ inconnu dans « Corps du courrier », ligne ${line}`],
    ['<p onclick="x()">', `ERROR HTML dans « Corps du courrier », ligne ${line}`],
    ['<script>alert(1)</script>', `ERROR HTML dans « Corps du courrier », ligne ${line}`],
    ['{{#if debiteur.siret}}SIRET{{/if}}', `ERROR Écriture non acceptée dans « Corps du courrier », ligne ${line}`],
    ['{{#each creance.factures}}{{facture.numero}}{{/each}}', `ERROR Écriture non acceptée dans « Corps du courrier », ligne ${line}`],
    ['{{@root.cabinet.nom}}', `ERROR Écriture non acceptée dans « Corps du courrier », ligne ${line}`],
    ['{{{debiteur.adresse}}}', `ERROR Champ mal fermé dans « Corps du courrier », ligne ${line}`],
    ['{{> mentions_recouvrement}}', `ERROR Écriture non acceptée dans « Corps du courrier », ligne ${line}`],
    ['{{debiteur.adresse', `ERROR Champ mal fermé dans « Corps du courrier », ligne ${line}`],
  ])('refuses %s', (extra, expected) => {
    expect(checkTextTemplate(specOf(letter), more(extra)).accepted).toBe(false);
    expect(labels(more(extra))).toContain(expected);
  });
  it('requires the first letter in a reminder, a subject on one line, and every zone written', () => {
    const without = { ...good, corps: good.corps.replace(/\{\{dossier\.premier_courrier_\w+\}\}/gu, '') };
    expect(labels(without)).toContain('ERROR Champ obligatoire absent de « Corps du courrier »');
    expect(labels({ ...good, objet: 'Mise en demeure\nde payer' })).toContain('ERROR « Objet du courrier » sur plusieurs lignes');
    expect(labels({ ...good, objet: ' ' })).toContain('ERROR « Objet du courrier » vide');
    expect(labels({ ...good, autre: 'x' })).toContain('ERROR Partie inconnue');
  });
  it('keeps the access code in the body of a letter alone', () => {
    expect(checkTextTemplate(specOf(letter), more('Votre code : {{debiteur.code_acces}}')).accepted).toBe(true);
    expect(labels({ ...good, objet: 'Code {{debiteur.code_acces}}' }).join()).toMatch(/ERROR Code d’accès non autorisé dans « Objet du courrier »/u);
    const email = item('relance-email-1');
    expect(checkTextTemplate(specOf(email), { ...catalogueZones(email), corps: `${catalogueZones(email).corps}\n{{debiteur.code_acces}}` }).accepted).toBe(
      false,
    );
  });
  it('suggests the closest field', () => {
    const report = checkTextTemplate(specOf(letter), more('{{debiteur.raison_social}}'));
    expect(report.checks[0]?.detail).toContain('vouliez-vous dire {{debiteur.raison_sociale}} ?');
  });
  it('warns about the words of a procedure and the 70-character SMS', () => {
    expect(labels(more('Sommation avant saisie')).join()).toMatch(/WARNING Vocabulaire de procédure/u);
    const sms = item('sms');
    expect(labels({ texte: `${catalogueZones(sms).texte} Prêt à payer ✓` }, sms).join()).toMatch(/WARNING SMS limité à 70 caractères/u);
  });
  it('imports, acknowledges the warnings, submits, then publishes by delegation', async () => {
    openAs('cl', '/parametres/modeles/demeure');
    await screen.findByRole('heading', { name: 'Mise en demeure', level: 1 });
    // A text file of sections « ## zone » (15/12/2026), downloaded and imported as `.txt`.
    expect(screen.getByRole('heading', { name: 'Texte du modèle' })).toBeVisible();
    expect(screen.getByText('mise-en-demeure-v4.txt')).toBeVisible();
    const zone = screen.getByLabelText('Déposez le fichier .txt modifié ici');
    expect(zone).toHaveAttribute('accept', '.txt');
    const source = ((await (await call('cl', '/templates/demeure')).json()) as { source: string }).source;
    // A file without its sections is no template.
    await userEvent.upload(zone, new File(['Bonjour'], 'mise-en-demeure-v5.txt', { type: 'text/plain' }));
    expect(await screen.findByText(/Ce fichier ne contient aucune section « ## … »/u)).toBeVisible();
    await userEvent.upload(zone, new File([`${source.trimEnd()}\n\nSommation`], 'mise-en-demeure-v5.txt', { type: 'text/plain' }));
    expect(await screen.findByText('mise-en-demeure-v5.txt')).toBeVisible();
    const submit = await screen.findByRole('button', { name: 'Soumettre pour validation' });
    expect(submit).toBeDisabled();
    // Rendered by the API with the components of the documents (15/12/2026), in a frame without any right.
    const frame = await screen.findByTitle('Aperçu du fichier importé');
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame.getAttribute('srcdoc')).toContain('Sommation');
    // Each field filled in, its code in the title of its mark alone.
    expect(frame.getAttribute('srcdoc')?.replace(/title="[^"]*"/gu, '')).not.toContain('{{');
    await userEvent.click(screen.getByRole('checkbox', { name: /J’ai vérifié ces alertes/ }));
    await userEvent.click(submit);
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Soumettre' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Valider et publier' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Valider et publier' }));
    expect(await screen.findByText('Version 5 publiée')).toBeVisible();
  });
  it('adds a template, opens it to import its text, then removes it; those of the catalogue are hidden only (13/12/2026)', async () => {
    openAs('cl', '/parametres/modeles');
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un modèle' }));
    // In a window since 24/12/2026, on « Courrier » first.
    expect(await screen.findByRole('radio', { name: /^Courrier/u })).toBeChecked();
    await userEvent.type(screen.getByRole('textbox', { name: /Nom du modèle/ }), 'Mise en demeure');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter le modèle' }));
    expect(await screen.findByText('Un modèle porte déjà ce nom.')).toBeVisible();
    await userEvent.clear(screen.getByRole('textbox', { name: /Nom du modèle/ }));
    await userEvent.type(screen.getByRole('textbox', { name: /Nom du modèle/ }), 'Relance après appel');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter le modèle' }));
    expect(await screen.findByRole('heading', { name: 'Relance après appel', level: 1 })).toBeVisible();
    expect((await screen.findByTitle('Aperçu du modèle')).getAttribute('srcdoc')).toContain('[TEXTE DU MODÈLE À IMPORTER]');
    expect(screen.getByText(/Des valeurs sont encore entre crochets/u)).toBeVisible();
    openAs('cl', '/parametres/modeles');
    expect(await screen.findByRole('link', { name: 'Modifier : Relance après appel' })).toBeVisible();
    // The firm's own alone are removed: one of the catalogue keeps « Masquer », and the API refuses to remove it.
    expect(screen.getByRole('button', { name: 'Masquer : Mise en demeure' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: /^Supprimer : / }).map((button) => button.getAttribute('aria-label'))).toEqual([
      'Supprimer : Relance après appel',
    ]);
    expect((await call('cl', '/templates/demeure', undefined, 'DELETE')).status).toBe(409);
    const remove = screen.getByRole('button', { name: 'Supprimer : Relance après appel' });
    expect(await axeViolations(remove.closest('ul')!)).toEqual([]);
    await userEvent.click(remove);
    const dialog = await inDialog();
    expect(dialog.getByText('Conservés')).toBeVisible();
    expect(await axeViolations(screen.getByRole('alertdialog'))).toEqual([]);
    await userEvent.click(dialog.getByRole('button', { name: 'Supprimer le modèle' }));
    expect(await screen.findByText('Modèle supprimé.')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Modifier : Relance après appel' })).toBeNull());
    // Its name is free again.
    expect((await call('cl', '/templates', { name: 'Relance après appel', kind: 'SMS' })).status).toBe(200);
  });
  it('shows a template in read only, with the merge fields of an example, in a window (05/12/2026, 18/12/2026)', async () => {
    openAs('hb', '/parametres/modeles');
    const show = await screen.findByRole('button', { name: 'Afficher : Relance amiable' });
    await userEvent.click(show);
    const window = await screen.findByRole('dialog', { name: 'Aperçu : Relance amiable' });
    const preview = within(window).getByRole('region', { name: 'Aperçu en lecture seule' });
    expect(await within(preview).findByText(/Lecture seule, avec les valeurs d’exemple/)).toBeVisible();
    expect(within(preview).queryByText(/\{creance\.principal\}/)).toBeNull();
    // A letter is always an A4 page: laid out at 794 × 1123 px, then scaled to the window.
    const page = await within(preview).findByTitle('Aperçu de « Relance amiable »');
    expect(page).toHaveAttribute('width', '794');
    expect(page).toHaveAttribute('height', '1123');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(show).toHaveFocus());
  });
  it('hides any template, the mandatory ones too, lists it under « Masqués », and no longer offers it (question 290)', async () => {
    openAs('ad', '/parametres/modeles');
    await userEvent.click(await screen.findByRole('button', { name: 'Masquer : Devis recouvrement amiable' }));
    expect(await screen.findByText('« Devis recouvrement amiable » est masqué : il n’est plus proposé à l’envoi ni à la génération.')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Réafficher : Devis recouvrement amiable' })).toBeVisible();
    expect(screen.getByText('Masqué')).toBeVisible();
    // What sends it on its own keeps using it, as said.
    await userEvent.click(screen.getByRole('button', { name: 'Masquer : Facture' }));
    expect(await screen.findByText(/reste utilisé par les reversements pour la facture de commission de chaque mois/)).toBeVisible();
    await screen.findByRole('button', { name: 'Réafficher : Facture' });
    await userEvent.click(screen.getByRole('button', { name: 'Masquer : Attestation de solde' }));
    await screen.findByRole('button', { name: 'Réafficher : Attestation de solde' });
    await userEvent.click(screen.getByRole('tab', { name: 'Masqués' }));
    expect(screen.getByRole('link', { name: 'Modifier : Attestation de solde' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Modifier : Mise en demeure' })).toBeNull();
    openAs('ad', '/facturation');
    // Its type has no other template: it is no longer offered; that of the invoice, hidden above, neither.
    expect(await screen.findByRole('radio', { name: /^Contrat/u })).toBeVisible();
    expect(screen.queryByRole('radio', { name: /^(?:Devis|Facture)/u })).toBeNull();
    openAs('ad', '/parametres/modeles');
    await userEvent.click(await screen.findByRole('button', { name: 'Réafficher : Devis recouvrement amiable' }));
    const told = await screen.findByText('« Devis recouvrement amiable » est de nouveau proposé à l’envoi et à la génération.');
    await userEvent.click(within(told.closest<HTMLElement>('[role="status"]')!).getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByRole('button', { name: 'Réafficher : Devis recouvrement amiable' })).toBeVisible();
    expect((await call('hb', '/templates/dev-amiable/show', {})).status).toBe(403);
    expect((await call('ad', '/templates/fac-com/hide', {})).status).toBe(409);
    expect((await call('ad', '/templates/fac-com/show', {})).status).toBe(204);
  });
  it('lets officers read only', async () => {
    openAs('hb', '/parametres/modeles');
    await screen.findByRole('link', { name: 'Ouvrir : Mise en demeure' });
    expect(screen.queryByRole('button', { name: 'Ajouter un modèle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Masquer|Supprimer) : / })).toBeNull();
    expect((await call('hb', '/templates', { name: 'Relance après appel', kind: 'LETTER' })).status).toBe(403);
    expect((await call('hb', '/templates/perso-000000000001', undefined, 'DELETE')).status).toBe(403);
    openAs('hb', '/parametres/modeles/demeure');
    await screen.findByRole('heading', { name: 'Mise en demeure', level: 1 });
    expect(screen.queryByRole('button', { name: 'Choisir un fichier' })).toBeNull();
    expect((await call('hb', '/templates/demeure/import', { zones: good, fileName: 'a.txt' })).status).toBe(403);
    expect((await call('dev', '/templates/demeure/review', { approved: true })).status).toBe(403);
  });
});

describe('account and help', () => {
  it('lets the Director and the Developer alone withdraw the delegation of the manager (19/12/2026)', async () => {
    openAs('ad', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Profil' }));
    expect(screen.queryByRole('switch', { name: 'Technique (Développeur)' })).toBeNull();
    await userEvent.click(await screen.findByRole('switch', { name: 'Administrative (Responsable du recouvrement)' }));
    expect(await screen.findByText('Délégation retirée.')).toBeVisible();
    expect((await call('cl', '/settings/firm/regles?version=0', {}, 'PUT')).status).toBe(403);
    expect((await call('cl', '/delegations/manager/administrative', { active: true }, 'PUT')).status).toBe(403);
    expect((await call('dev', '/delegations/manager/administrative', { active: true }, 'PUT')).status).toBe(204);
    expect((await call('dev', '/delegations/developer/technical', { active: true }, 'PUT')).status).toBe(404);
  });
  it('lets the Director alone change their own role, and says why it is refused (17/12/2026)', async () => {
    openAs('ad', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Profil' }));
    const card = within((await screen.findByRole('heading', { name: 'Mon rôle' })).closest('section') ?? document.body);
    await userEvent.click(card.getByRole('button', { name: 'Changer mon rôle' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Responsable du recouvrement')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Changer mon rôle' }));
    expect(await screen.findByText(/déjà tenu : il n’y en a qu’un/)).toBeVisible();
    expect((await call('cl', '/account/role', { role: 'CLAIMS_OFFICER' }, 'PUT')).status).toBe(403);
    expect((await call('ad', '/account/role', { role: 'DEVELOPER' }, 'PUT')).status).toBe(409);
    cleanup();
    openAs('cl', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Profil' }));
    await screen.findByRole('heading', { name: 'Informations personnelles' });
    expect(screen.queryByRole('heading', { name: 'Mon rôle' })).toBeNull();
  });
  it('signs out the other sessions after confirmation', async () => {
    openAs('cl', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Sécurité et connexion' }));
    await userEvent.click(screen.getByRole('button', { name: 'Déconnecter les autres sessions' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Déconnecter les autres sessions' }));
    await waitFor(() => expect(screen.queryByText('Navigateur mobile · iPhone')).toBeNull());
  });
  it('shows the backup codes once, after the first second factor', async () => {
    openAs('hb', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Sécurité et connexion' }));
    await userEvent.click(screen.getByRole('button', { name: 'Utiliser une application' }));
    await enterCode('Code à 6 chiffres', '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Activer' }));
    expect(await screen.findByText('Codes de secours')).toBeVisible();
    expect(screen.getAllByText(/^\d{4}-\d{4}$/)).toHaveLength(8);
    await userEvent.click(screen.getByRole('button', { name: "J'ai conservé mes codes" }));
    expect(screen.queryByText('Codes de secours')).toBeNull();
    // A second one brings no new code.
    await userEvent.click(screen.getByRole('button', { name: 'Changer d’application' }));
    await enterCode('Code à 6 chiffres', '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Activer' }));
    await waitFor(() => expect(screen.queryByLabelText('Code à 6 chiffres')).toBeNull());
    expect(screen.queryByText('Codes de secours')).toBeNull();
  });
  it.each([
    [422, { code: 'INVALID_CREDENTIALS' }, 'Mot de passe actuel incorrect.'],
    [422, { code: 'INVALID', fields: ['password'] }, 'Le nouveau mot de passe doit être différent de votre adresse e-mail.'],
    [423, { code: 'LOCKED' }, 'Compte bloqué pendant 15 minutes après 5 tentatives échouées.'],
  ])('explains the refusal of a password: %s %j', async (status, body, text) => {
    server.use(http.put('/api/account/password', () => HttpResponse.json(body, { status })));
    openAs('cl', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Sécurité et connexion' }));
    await userEvent.type(screen.getByLabelText('Mot de passe actuel'), 'motdepasse12');
    await userEvent.type(screen.getByLabelText('Nouveau mot de passe'), 'Un-mot-de-passe-9!');
    await userEvent.type(screen.getByLabelText('Confirmer le nouveau mot de passe'), 'Un-mot-de-passe-9!');
    await userEvent.click(screen.getByRole('button', { name: 'Mettre à jour le mot de passe' }));
    expect(await screen.findByText(text)).toBeVisible();
  });
  it('ticks the rules of a new password, shows it, and asks for it twice (11/12/2026)', async () => {
    openAs('cl', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Sécurité et connexion' }));
    const next = screen.getByLabelText('Nouveau mot de passe');
    const kept = () =>
      within(screen.getByRole('list', { name: 'Règles du mot de passe' }))
        .getAllByRole('listitem')
        .map((item) => item.hasAttribute('data-ok'));
    expect(kept()).toEqual([false, false, false, false, false]);
    await userEvent.type(screen.getByLabelText('Mot de passe actuel'), 'motdepasse12');
    await userEvent.type(next, 'Un-mot-de-passe-9!');
    expect(kept()).toEqual([true, true, true, true, false]);
    await userEvent.click(screen.getByRole('button', { name: 'Afficher : Nouveau mot de passe' }));
    expect(next).toHaveAttribute('type', 'text');
    await userEvent.type(screen.getByLabelText('Confirmer le nouveau mot de passe'), 'Autre-mot-9!');
    await userEvent.click(screen.getByRole('button', { name: 'Mettre à jour le mot de passe' }));
    expect(await screen.findByText('Les deux saisies ne sont pas identiques.')).toBeVisible();
    await userEvent.clear(screen.getByLabelText('Confirmer le nouveau mot de passe'));
    await userEvent.type(screen.getByLabelText('Confirmer le nouveau mot de passe'), 'Un-mot-de-passe-9!');
    expect(kept()).toEqual([true, true, true, true, true]);
    await userEvent.click(screen.getByRole('button', { name: 'Mettre à jour le mot de passe' }));
    expect(await screen.findByText('Mot de passe modifié. Vos autres sessions ont été fermées.')).toBeVisible();
    expect(next).toHaveValue('');
  });
  it('keeps a personal mobile, never shown in the list of the team (19/12/2026)', async () => {
    openAs('cl', '/compte');
    const mobile = await screen.findByLabelText(/^Mobile personnel/);
    await userEvent.type(mobile, '06 12 34');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Ce numéro de mobile n’est pas valide.')).toBeVisible();
    await userEvent.clear(mobile);
    await userEvent.type(mobile, '0612345678');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Profil enregistré.')).toBeVisible();
    openAs('ad', '/rapports?onglet=collaborateurs');
    const row = (await screen.findByText('cl@legarec.fr')).closest('tr')!;
    expect(within(row).queryByText('06 12 34 56 78')).toBeNull();
  });
  it('chooses a lock code in four masked boxes, typed twice (12/12/2026)', async () => {
    openAs('cl', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Sécurité et connexion' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Choisir un code' }));
    const code = screen.getByRole('group', { name: 'Code à 4 chiffres' });
    expect(code.querySelectorAll('input[type="password"]')).toHaveLength(4);
    expect(code.querySelector('input')).toHaveAccessibleName('Chiffre 1 sur 4');
    await enterCode(code, '2580');
    await enterCode('Confirmer le code', '2581');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le code' }));
    expect(await screen.findByText('Les deux codes ne sont pas identiques.')).toBeVisible();
    await enterCode('Confirmer le code', '2580');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le code' }));
    expect(await screen.findByText('Code de verrouillage enregistré.')).toBeVisible();
  });
  it('says that the network is cut, rather than that the password is wrong', async () => {
    server.use(http.put('/api/account/password', () => HttpResponse.error()));
    openAs('cl', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Sécurité et connexion' }));
    await userEvent.type(screen.getByLabelText('Mot de passe actuel'), 'motdepasse12');
    await userEvent.type(screen.getByLabelText('Nouveau mot de passe'), 'Un-mot-de-passe-9!');
    await userEvent.type(screen.getByLabelText('Confirmer le nouveau mot de passe'), 'Un-mot-de-passe-9!');
    await userEvent.click(screen.getByRole('button', { name: 'Mettre à jour le mot de passe' }));
    expect(await screen.findByText('Le service ne répond pas. Vérifiez votre connexion et réessayez.')).toBeVisible();
    expect(screen.getByLabelText('Nouveau mot de passe')).toHaveValue('Un-mot-de-passe-9!');
  });
  it('refuses a wrong code of the application, and lets one give up', async () => {
    openAs('hb', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Sécurité et connexion' }));
    await userEvent.click(screen.getByRole('button', { name: 'Utiliser une application' }));
    await enterCode('Code à 6 chiffres', '000000');
    await userEvent.click(screen.getByRole('button', { name: 'Activer' }));
    expect(await screen.findByText(/Code incorrect/)).toBeVisible();
    expect(screen.queryByText('Codes de secours')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByLabelText('Code à 6 chiffres')).toBeNull();
    expect(screen.getByText('Non activée')).toBeVisible();
  });
  it('has no axe violation on the security of the account, from the code to the backup codes', async () => {
    openAs('hb', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Sécurité et connexion' }));
    const main = screen.getByRole('main');
    expect(await axeViolations(main)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Utiliser une application' }));
    await enterCode('Code à 6 chiffres', '123456');
    expect(await axeViolations(main)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Activer' }));
    expect(await screen.findByText('Codes de secours')).toBeVisible();
    expect(await axeViolations(main)).toEqual([]);
  });
  it('says that the service is away, or that the account is locked, while a second factor is set up', async () => {
    openAs('cl', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Sécurité et connexion' }));
    server.use(http.post('/api/account/two-factor/totp', () => HttpResponse.json({ code: 'INTERNAL' }, { status: 500 }), { once: true }));
    const start = screen.getByRole('button', { name: /application/ });
    await userEvent.click(start);
    expect(await screen.findByText(/Le service ne répond pas/)).toBeVisible();
    await userEvent.click(start);
    await enterCode('Code à 6 chiffres', '123456');
    server.use(http.post('/api/account/two-factor/totp/verify', () => HttpResponse.json({ code: 'LOCKED' }, { status: 423 })));
    await userEvent.click(screen.getByRole('button', { name: 'Activer' }));
    expect(await screen.findByText(/Compte bloqué pendant 15 minutes/)).toBeVisible();
  });
  it('says what a substitute receives', async () => {
    openAs('cl', '/compte');
    await userEvent.click(await screen.findByRole('tab', { name: 'Profil' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Informations : Absence et remplacement' }));
    expect(await screen.findByText(/notifications neutres, sans accès à vos dossiers/)).toBeVisible();
  });
  it('cannot switch off the second factor of the Developer', async () => {
    expect((await call('dev', '/account/two-factor', undefined, 'DELETE')).status).toBe(403);
    expect((await call('cl', '/account/two-factor', undefined, 'DELETE')).status).toBe(204);
  });
  it('finds an article', async () => {
    openAs('cl', '/aide');
    // One search field, the one of the top bar (28/12/2026): the page keeps its frequent searches.
    await userEvent.click(await screen.findByRole('button', { name: 'Double authentification' }));
    expect(within(screen.getByRole('main')).queryByRole('searchbox')).toBeNull();
    // The result shows the summary of the article; the summary by theme below lists the title alone.
    expect(screen.getByRole('link', { name: /Activer la double authentification.*Protéger votre compte/ })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/SEPA|carte bancaire/i);
  });
});

// Last: the toast of an extension stays on screen a while (DECISIONS.md, 28/11/2026).
describe('telephony settings', () => {
  it('takes the address of the 3CX instance in Secrets et clés and the extensions in Téléphonie, then opens 3CX from Appels', async () => {
    openAs('dev', '/parametres/techniques/secrets');
    const address = await screen.findByLabelText('Adresse du standard 3CX');
    expect(address).toHaveValue('');
    expect(document.body.textContent).not.toMatch(/on3cx/);
    await userEvent.type(address, 'http://cabinet.3cx.fr');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Saisissez une adresse en https, par exemple https://votre-cabinet.3cx.fr.')).toBeVisible();
    await userEvent.clear(address);
    await userEvent.type(address, 'https://cabinet.3cx.fr');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const dialog = screen.queryByRole('alertdialog');
    if (dialog) await userEvent.click(within(dialog).getByRole('button', { name: /Enregistrer|Confirmer/ }));
    await waitFor(() => expect(screen.queryByText(/Modifications non enregistrées/)).toBeNull());
    cleanup();
    openAs('dev', '/parametres/techniques/telephonie');
    expect(await screen.findByText('Se saisit dans Secrets et clés, avec les clés de 3CX')).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier le poste de Hugo BENALI' }));
    const extension = screen.getByLabelText('Poste de Hugo BENALI');
    await userEvent.clear(extension);
    await userEvent.type(extension, '7');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le poste de Hugo BENALI' }));
    expect(await screen.findByText('De 2 à 6 chiffres, ou vide pour le standard seul.')).toBeVisible();
    await userEvent.type(extension, '05');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le poste de Hugo BENALI' }));
    expect(await screen.findByText('Poste 3CX enregistré.')).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
    openAs('cl', '/appels');
    const open = await screen.findByRole('button', { name: 'Ouvrir 3CX' });
    expect(open).toBeEnabled();
  });
  it('leaves Ouvrir 3CX greyed while no address is typed', async () => {
    openAs('cl', '/appels');
    expect(await screen.findByRole('button', { name: 'Ouvrir 3CX' })).toBeDisabled();
  });
});

describe('signature of the letters', () => {
  it('lets a Director choose the Directeur signataire and put the signature of the firm (questions 308 and 378)', async () => {
    openAs('ad', '/parametres/cabinet');
    const card = within((await screen.findByRole('heading', { name: 'Signature des courriers' })).closest('section') ?? document.body);
    expect(await card.findByText('Par défaut : le premier Directeur en fonction.')).toBeVisible();
    expect(card.getByText('Aucune signature du cabinet : courriers signés « Service recouvrement ».')).toBeVisible();
    await userEvent.selectOptions(card.getByLabelText('Directeur signataire'), 'Julien Morel');
    await userEvent.click(card.getByRole('button', { name: 'Enregistrer' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Marie Dubreuil')).toBeVisible();
    expect(dialog.getByText('Julien Morel')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Changer le signataire' }));
    expect(await screen.findByText('Julien Morel signe désormais pour le cabinet.')).toBeVisible();
    await waitFor(() => expect(card.queryByText('Par défaut : le premier Directeur en fonction.')).toBeNull());
    // The firm's image, one for all the Directors, after a confirmation, then the antivirus.
    await userEvent.upload(card.getByLabelText('Déposez l’image de la signature du cabinet'), new File(['png'], 'signature.png', { type: 'image/png' }));
    await userEvent.click(card.getByRole('button', { name: 'Déposer l’image' }));
    const put = await inDialog();
    expect(put.getByText(/^signature\.png/)).toBeVisible();
    await userEvent.click(put.getByRole('button', { name: 'Déposer' }));
    expect(await card.findByText(/Nouvelle image en cours d’analyse antivirus/)).toBeVisible();
  });
  it('shows who signs to the other roles, without anything to change', async () => {
    openAs('cl', '/parametres/cabinet');
    expect(await screen.findByText('Directeur signataire : Marie Dubreuil')).toBeVisible();
    expect(screen.queryByLabelText('Directeur signataire')).toBeNull();
    expect(screen.queryByText('Déposez l’image de la signature du cabinet')).toBeNull();
    expect((await call('cl', '/firm-signature/signer', { directorId: '0193a7f2-6c1e-7b3d-9f40-00000000000b', current: null }, 'PUT')).status).toBe(403);
  });
  it('has no search field of its own and never shows online payment', async () => {
    openAs('cl', '/parametres');
    expect(await screen.findByRole('link', { name: /Cabinet/ })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/Paiement en ligne|SEPA|PCI/);
    expect(within(screen.getByRole('main')).queryByRole('searchbox')).toBeNull();
  });
});

describe('audit journal', () => {
  it('shows its lines by pages of 25, a dash where nobody acted for someone, and finds what was validated (13/12/2026)', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => [
      `${String(28 - Math.floor(i / 3)).padStart(2, '0')}/11/2026 10:${String(i).padStart(2, '0')}`,
      i % 2 ? 'Camille Laurent' : 'Marie Dubreuil',
      i === 0 ? 'Dora Test' : '',
      i === 1 ? 'Échéancier de 8 mois validé' : `Connexion réussie n° ${i}`,
      '91.168.•••.12',
    ]);
    server.use(
      http.get('/api/settings/techniques/audit', () =>
        HttpResponse.json({
          id: 'audit',
          version: 0,
          canEdit: false,
          blocks: [],
          tables: [
            {
              id: 'audit',
              title: 'Journal d’audit',
              description: 'Chaque connexion et chaque action sensible est enregistrée.',
              columns: ['Date', 'Utilisateur', 'Pour le compte de', 'Action', 'Adresse IP'],
              rows,
            },
          ],
          notes: [],
        }),
      ),
    );
    openAs('ad', '/parametres/techniques/audit');
    const table = await screen.findByRole('table', { name: 'Journal d’audit' });
    expect(within(table).getAllByRole('row')).toHaveLength(26);
    expect(screen.getByText('1–25 sur 60 actions')).toBeVisible();
    expect(within(table).getAllByRole('row')[2]).toHaveTextContent('—');
    await userEvent.click(screen.getByRole('button', { name: 'Page suivante' }));
    expect(await screen.findByText('26–50 sur 60 actions')).toBeVisible();
    expect(within(screen.getByRole('table', { name: 'Journal d’audit' })).getByText('Connexion réussie n° 25')).toBeVisible();
    // A filter starts again from the first page; « Validations » finds « validé ».
    await userEvent.selectOptions(screen.getByLabelText('Filtrer par type'), 'Validations');
    const found = screen.getByRole('table', { name: 'Journal d’audit' });
    expect(within(found).getAllByRole('row')).toHaveLength(2);
    expect(within(found).getByText('Échéancier de 8 mois validé')).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Pagination du journal d’audit' })).toBeNull();
  });
});

describe('Paramètres techniques › Maintenance (17/12/2026)', () => {
  afterEach(() => vi.useRealTimers());
  const HOUR = 3_600_000;

  it('schedules the maintenance with dates picked in a calendar, by keyboard, after a confirmation, and passes axe', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-17T10:00:00.000Z'));
    const user = userEvent.setup();
    openAs('dev', '/parametres/techniques/maintenance');
    const start = await screen.findByRole('button', { name: 'Début programmé' });
    expect(start).toHaveAccessibleDescription('Heure de Paris');
    expect(screen.getByRole('button', { name: 'Retour prévu' })).toBeVisible();
    expect(screen.getByLabelText('Prévenir les utilisateurs')).toHaveValue('24 h avant');
    expect(screen.getByRole('switch', { name: 'Fin automatique' })).toBeChecked();
    expect(await axeViolations(document.body)).toEqual([]);
    // The start: opened with Entrée, tomorrow by the arrows, 22:00 typed, validated.
    start.focus();
    await user.keyboard('{Enter}');
    const today = await screen.findByRole('button', { name: '17 décembre 2026' });
    for (let step = 0; step < 6 && document.activeElement !== today; step += 1) await user.tab();
    expect(today).toHaveFocus();
    await user.keyboard('{ArrowRight}{Enter}');
    await user.keyboard('2200');
    await user.tab();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Début programmé' })).toHaveTextContent('18/12/2026 à 22:00');
    // A return before the start is refused, said beside the field.
    const back = screen.getByRole('button', { name: 'Retour prévu' });
    back.focus();
    await user.keyboard('{Enter}');
    const sameDay = await screen.findByRole('button', { name: '17 décembre 2026' });
    for (let step = 0; step < 6 && document.activeElement !== sameDay; step += 1) await user.tab();
    await user.keyboard('{Enter}');
    await user.keyboard('2300');
    await user.tab();
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Le retour prévu doit suivre le début programmé.')).toBeVisible();
    // The next day at 06:00, then the message.
    back.focus();
    await user.keyboard('{Enter}');
    const nextDay = await screen.findByRole('button', { name: '19 décembre 2026' });
    nextDay.focus();
    await user.keyboard('{Enter}');
    await user.keyboard('0600');
    await user.tab();
    await user.keyboard('{Enter}');
    await user.type(screen.getByLabelText('Message affiché'), 'Mise à jour annuelle de la base.');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Programmer la maintenance ?')).toBeVisible();
    expect(dialog.getByText('Le 18/12/2026 à 22 h 00')).toBeVisible();
    expect(dialog.getByText('Le 19/12/2026 à 06 h 00')).toBeVisible();
    expect(dialog.getByText('Oui, au retour prévu')).toBeVisible();
    await user.click(dialog.getByRole('button', { name: 'Programmer la maintenance' }));
    expect(await screen.findByText('« Maintenance » enregistré.')).toBeVisible();
    const saved = (await (await call('dev', '/settings/techniques/maintenance')).json()) as { blocks: { fields: { id: string; value: string }[] }[] };
    const value = (id: string) => saved.blocks.flatMap((block) => block.fields).find((field) => field.id === id)?.value;
    expect([value('startsAt'), value('endsAt'), value('message')]).toEqual([
      '2026-12-18T21:00:00.000Z',
      '2026-12-19T05:00:00.000Z',
      'Mise à jour annuelle de la base.',
    ]);
  });

  it('refuses a link in the message and a start in the past', async () => {
    expect((await call('dev', '/settings/techniques/maintenance?version=0', { message: 'Voir www.legarec.fr' }, 'PUT')).status).toBe(422);
    expect((await call('dev', '/settings/techniques/maintenance?version=0', { startsAt: new Date(Date.now() - HOUR).toISOString() }, 'PUT')).status).toBe(422);
  });

  it('announces a scheduled maintenance with a banner during « Prévenir les utilisateurs », which passes axe', async () => {
    const startsAt = new Date(Date.now() + 3 * HOUR).toISOString();
    const endsAt = new Date(Date.now() + 5 * HOUR).toISOString();
    expect((await call('dev', '/settings/techniques/maintenance?version=0', { startsAt, endsAt }, 'PUT')).status).toBe(204);
    openAs('hb', '/');
    const banner = (await screen.findByText('Maintenance programmée')).closest('[role="status"]')!;
    expect(banner).toHaveTextContent(/Legarec sera indisponible .* à partir de \d\d h \d\d, retour prévu .*Enregistrez votre travail avant\./u);
    expect(await axeViolations(banner)).toEqual([]);
  });
});
