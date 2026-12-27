import { http, HttpResponse } from 'msw';
import { planApprovals, splitPlan } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { resetCollection } from '../../mocks/routes/collection';
import { resetSettings } from '../../mocks/routes/settings';
import { call, mockApi, openAs, showStatistics } from '../../testing';
import { wholeText } from '../../../../../packages/ui/src/testing';

const server = mockApi();
beforeEach(resetCollection);
const inDialog = async () => within(await screen.findByRole('alertdialog'));
/** Opens the detail of a plan under its row (22/12/2026). */
const openPlan = async (name: string) => userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name}`, 'u') }));
/** « Nouvel échéancier »: the debtor is chosen first, then the simulator opens on it. */
const newPlanFor = async (name: string) => {
  await userEvent.click(await screen.findByRole('button', { name: /Nouvel échéancier/ }));
  await userEvent.click(await screen.findByRole('radio', { name: new RegExp(name, 'u') }));
  await userEvent.click(screen.getByRole('button', { name: 'Continuer' }));
};

it('splits plans without losing a cent and applies the approval chain', () => {
  for (const months of [2, 3, 7, 24]) expect(splitPlan(2960033, months).reduce((a, b) => a + b, 0)).toBe(2960033);
  expect(planApprovals(6, 6, false)).toEqual([]);
  expect(planApprovals(7, 6, false)).toEqual(['COLLECTION_MANAGER', 'CREDITOR']);
  expect(planApprovals(7, 6, true)).toEqual(['CREDITOR']);
});

describe('payment plans', () => {
  it('requires a reason to refuse and offers neither card nor direct debit', async () => {
    openAs('cl', '/echeanciers');
    await userEvent.click(await screen.findByRole('button', { name: 'Refuser l’échéancier de Garage Valmont' }));
    const dialog = await inDialog();
    expect(dialog.getByRole('button', { name: 'Refuser la demande' })).toBeDisabled();
    await userEvent.type(dialog.getByLabelText('Motif du refus'), 'Accord refusé');
    await userEvent.click(dialog.getByRole('button', { name: 'Refuser la demande' }));
    expect(await screen.findByText('Refusé · le gestionnaire est prévenu')).toBeVisible();
    expect(document.body.textContent).not.toMatch(/SEPA|Carte bancaire/);
  });
  it('shows who signed a plan, and checks its signature again (question 449)', async () => {
    openAs('cl', '/echeanciers');
    await openPlan('SCI Les Tilleuls');
    expect(await screen.findByText(/Signé le 28\/09\/2026 à 10:42:17 par Hélène Martin · code par SMS/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Vérifier la signature' }));
    expect(await screen.findByText(/Signature vérifiée/)).toBeVisible();
    expect(screen.getByText('Par SMS au 06 12 34 56 42')).toBeVisible();
  });
  it('shows the installments in a calendar, and back to the list', async () => {
    openAs('cl', '/echeanciers');
    await userEvent.click(await screen.findByRole('button', { name: 'Calendrier' }));
    const calendar = await screen.findByRole('region', { name: 'Calendrier des échéances' }, { timeout: 5000 });
    expect(within(calendar).getByText(/échéances? ce mois-ci/)).toBeVisible();
    expect(within(calendar).getByText('Échéance impayée')).toBeVisible();
    expect(calendar.textContent).not.toMatch(/\b(LUN|MAR|MER|JEU|VEN|SAM|DIM)\b/);
    await userEvent.click(screen.getByRole('button', { name: 'Liste' }));
    expect(await screen.findByRole('table', { name: 'Plans de paiement' })).toBeInTheDocument();
  });
  it('asks for the creditor agreement above the threshold', async () => {
    openAs('cl', '/echeanciers');
    await newPlanFor('Atelier Mistral');
    const plus = await screen.findByRole('button', { name: 'Une mensualité de plus' });
    for (let i = 0; i < 3; i += 1) await userEvent.click(plus);
    expect(screen.getByText(/exige son accord/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Demander l’accord du créancier' }));
    expect((await inDialog()).getByText(/Responsable du recouvrement, puis/)).toBeVisible();
  });
  it('reminds the next installment by e-mail, as it was shown (question 221)', async () => {
    openAs('cl', '/echeanciers');
    await openPlan('SCI Les Tilleuls');
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer un rappel' }));
    const dialog = await inDialog();
    expect(dialog.getByText(/Un e-mail rappelle la prochaine échéance/)).toBeVisible();
    expect(dialog.queryByText(/SMS/)).toBeNull();
    expect(dialog.getByText('Échéance')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer le rappel' }));
    expect(await screen.findByText(/Rappel de l’échéance envoyé à .+ par e-mail\./)).toBeVisible();
    // Another installment than the next one is refused.
    expect((await call('cl', '/payment-plans/p1/reminder', { number: 12, amount: 1 })).status).toBe(409);
  });
  it('tells the debtor of a plan that waits for its signature, no longer from Rédiger un courrier (24/12/2026)', async () => {
    openAs('hb', '/echeanciers');
    await openPlan('Groupe Hélio');
    await userEvent.click(await screen.findByRole('button', { name: 'Prévenir le débiteur' }));
    // Nothing to recall before it is signed.
    expect(screen.queryByRole('button', { name: 'Envoyer un rappel' })).toBeNull();
    const dialog = await inDialog();
    expect(dialog.getByText(/où l’échéancier se lit et se signe/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer l’e-mail' }));
    expect(await screen.findByText(/E-mail envoyé à .+ l’échéancier est à signer dans son espace\./)).toBeVisible();
  });
  it('reserves validation to the Collection manager', async () => {
    expect((await call('ad', '/payment-plans/requests/q1', { decision: 'APPROVED', version: 1 }, 'PUT')).status).toBe(403);
    expect((await call('hb', '/payment-plans/requests/q1', { decision: 'APPROVED', version: 1 }, 'PUT')).status).toBe(403);
    openAs('ad', '/echeanciers');
    // The two plans beyond the mandate; the debtor's request waits for whoever holds its case (17/12/2026).
    expect(await screen.findAllByText('En attente du Responsable')).toHaveLength(2);
    expect(screen.getByText('En attente du gestionnaire')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Valider/ })).toBeNull();
  });
  it('lets the Developer act on the plans in his own name, but not validate them (question 410; 19/12/2026)', async () => {
    openAs('dev', '/echeanciers');
    // The validation of a long plan stays the Responsable's (question 86).
    expect(await screen.findAllByText('En attente du Responsable')).toHaveLength(2);
    expect(screen.queryByText('Pour le compte du Directeur')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Valider/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Proposer un échéancier à Fromagerie Durand' })).toBeVisible();
    expect((await call('dev', '/payment-plans/requests/q1', { decision: 'APPROVED', version: 1 }, 'PUT')).status).toBe(403);
    // The actions of a plan, as the manager has them.
    await openPlan('SCI Les Tilleuls');
    expect(await screen.findByRole('button', { name: 'Modifier le plan' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer un rappel' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer le rappel' }));
    expect(await screen.findByText(/Rappel de l’échéance envoyé à .+ par e-mail\./)).toBeVisible();
    // A plan proposed from the simulator, on a case of an officer.
    await newPlanFor('Atelier Mistral');
    await userEvent.click(await screen.findByRole('button', { name: 'Proposer au débiteur' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer au débiteur' }));
    expect(await screen.findByText(/Échéancier proposé à .+, en attente de signature\. E-mail envoyé au débiteur\./)).toBeVisible();
  });
  it('says why the e-mail did not leave, the plan proposed all the same (26/12/2026)', async () => {
    server.use(http.post('/api/payment-plans', () => HttpResponse.json({ notice: 'INDIVIDUAL' })));
    openAs('cl', '/echeanciers');
    await newPlanFor('Atelier Mistral');
    await userEvent.click(await screen.findByRole('button', { name: 'Proposer au débiteur' }));
    const dialog = await inDialog();
    expect(dialog.getByText(/Un e-mail part au débiteur/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer au débiteur' }));
    expect(await screen.findByText(/Échéancier proposé à .+ L’e-mail au débiteur n’est pas parti : .+particulier\./)).toBeVisible();
  });
});

describe('the follow-up of the plans (17/12/2026)', () => {
  it('has its tabs in the address, « Signature attendue » and « Clos » among them', async () => {
    openAs('cl', '/echeanciers?onglet=clos');
    const tabs = await screen.findByRole('tablist', { name: 'État des plans' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent?.replace(/\d+/gu, '').trim()),
    ).toEqual(['Tous', 'À jour', 'En défaut', 'À valider', 'Signature attendue', 'Clos']);
    const table = await screen.findByRole('table', { name: 'Plans de paiement' });
    expect(within(table).getByText('Annulé')).toBeVisible();
    expect(within(table).queryByText('À jour')).toBeNull();
    await userEvent.click(within(tabs).getByRole('tab', { name: /Signature attendue/ }));
    expect(await within(table).findByText('Accord débiteur')).toBeVisible();
    expect(within(table).getByText('Groupe Hélio')).toBeVisible();
    // An ended plan says why, and offers no action.
    await userEvent.click(within(tabs).getByRole('tab', { name: /Clos/ }));
    await userEvent.click(await within(table).findByRole('button', { name: /Garage Valmont/ }));
    expect(await screen.findByText('Motif : Passage en contentieux')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Annuler le plan' })).toBeNull();
  });
  it('says the tolerance before a default, and filters by officer and by installment', async () => {
    openAs('cl', '/echeanciers');
    await showStatistics();
    expect(await screen.findByText('Après 8 jours de tolérance')).toBeVisible();
    await userEvent.selectOptions(screen.getByLabelText('Gestionnaire'), 'Hugo Benali');
    const table = screen.getByRole('table', { name: 'Plans de paiement' });
    expect(await within(table).findByText('Groupe Hélio')).toBeVisible();
    expect(within(table).queryByText('SCI Les Tilleuls')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Gestionnaire'), 'Tous les gestionnaires');
    await userEvent.selectOptions(screen.getByLabelText('Échéance'), 'Échéance impayée');
    expect(await within(table).findByText('Nordis Logistique')).toBeVisible();
    expect(within(table).queryByText('SCI Les Tilleuls')).toBeNull();
  });
  it('cancels a plan with a reason, after its summary', async () => {
    openAs('cl', '/echeanciers');
    await openPlan('SCI Les Tilleuls');
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler le plan' }));
    const dialog = await inDialog();
    expect(dialog.getByText('SCI Les Tilleuls')).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Annuler le plan' })).toBeDisabled();
    await userEvent.type(dialog.getByLabelText('Motif de l’annulation'), 'Paiement intégral reçu');
    await userEvent.click(dialog.getByRole('button', { name: 'Annuler le plan' }));
    expect(await screen.findByText('Échéancier de SCI Les Tilleuls annulé, les relances reprennent.')).toBeVisible();
    // The version shown has changed: a second cancellation is refused.
    expect((await call('cl', '/payment-plans/p1/cancellation', { reason: 'Encore', version: 1 })).status).toBe(409);
  });
  it('deletes a plan never signed, after its summary; a running plan keeps « Annuler le plan » (19/12/2026)', async () => {
    openAs('cl', '/echeanciers');
    const table = await screen.findByRole('table', { name: 'Plans de paiement' });
    await userEvent.click(await within(table).findByRole('button', { name: /^Bâtiplus SAS/ }));
    expect(screen.queryByRole('button', { name: 'Annuler le plan' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Supprimer l’échéancier' }));
    const dialog = await inDialog();
    expect(dialog.getByText(/n’a jamais été signé/u)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Supprimer l’échéancier' }));
    expect(await screen.findByText('Échéancier de Bâtiplus SAS supprimé.')).toBeVisible();
    expect(await call('cl', '/payment-plans/p5/deletion', { version: 1 })).toMatchObject({ status: 404 });
    // A running plan is never deleted, only cancelled.
    expect((await call('cl', '/payment-plans/p1/deletion', { version: 1 })).status).toBe(409);
  });
  it('deletes from the list, after a confirmation, a plan never signed, ended or not (22/12/2026)', async () => {
    openAs('cl', '/echeanciers');
    const table = await screen.findByRole('table', { name: 'Plans de paiement' });
    const bin = { name: 'Supprimer l’échéancier de Bâtiplus SAS' };
    // A signed plan has no bin.
    expect(await within(table).findByRole('button', bin)).toBeVisible();
    expect(within(table).queryByRole('button', { name: 'Supprimer l’échéancier de SCI Les Tilleuls' })).toBeNull();
    await userEvent.click(within(table).getByRole('button', bin));
    const dialog = await inDialog();
    await userEvent.click(dialog.getByRole('button', { name: 'Annuler' }));
    expect(within(table).getByRole('button', bin)).toBeVisible();
    expect((await call('cl', '/payment-plans/p5/cancellation', { reason: 'Erreur', version: 1 })).status).toBe(204);
    // Signed and paid in part, then cancelled: kept.
    expect((await call('cl', '/payment-plans/p9/deletion', { version: 1 })).status).toBe(409);
    expect((await call('cl', '/payment-plans/p5/deletion', { version: 2 })).status).toBe(204);
  });
  it('replaces a running plan by a new version from « Modifier le plan »', async () => {
    openAs('cl', '/echeanciers?onglet=en-defaut');
    await userEvent.click(await screen.findByRole('button', { name: /Nordis Logistique/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier le plan' }));
    expect(await screen.findByText('Modifier l’échéancier')).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: 'Remplacer le plan' }));
    const dialog = await inDialog();
    expect(dialog.getByText(/L’échéancier en cours est annulé et remplacé/)).toBeVisible();
    expect(dialog.getByText('Plan remplacé')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Remplacer le plan' }));
    expect(await screen.findByText(/remplacé par la nouvelle version\./)).toBeVisible();
  });
  it('leaves the Director without action on a plan of someone else, and lets him export the list', async () => {
    openAs('ad', '/echeanciers');
    expect(await screen.findByRole('button', { name: 'Exporter' })).toBeVisible();
    await openPlan('SCI Les Tilleuls');
    expect(await screen.findByRole('list', { name: 'Mensualités' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Annuler le plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Modifier le plan' })).toBeNull();
    expect((await call('ad', '/payment-plans/p1/cancellation', { reason: 'Erreur', version: 1 })).status).toBe(403);
    expect((await call('hb', '/payment-plans/p1/revision', { months: 3, method: 'CHEQUE', expected: 703_400, version: 1 })).status).toBe(404);
  });
});

describe('the page rewritten (22/12/2026)', () => {
  it('lists the plans in default first and the ended ones last, with how late each is', async () => {
    openAs('cl', '/echeanciers');
    const table = await screen.findByRole('table', { name: 'Plans de paiement' });
    await within(table).findByText('Transports Lemaire');
    const names = within(table)
      .getAllByRole('button', { expanded: false })
      .map((button) => button.textContent ?? '');
    const at = (name: string) => names.findIndex((text) => text.startsWith(name));
    expect([at('Transports Lemaire'), at('Nordis Logistique')].sort()).toEqual([0, 1]);
    expect(at('Garage Valmont')).toBeGreaterThan(at('Groupe Hélio'));
    expect(at('Imprimerie Castel')).toBe(names.length - 1);
    const row = within(table).getByRole('row', { name: /^Transports Lemaire/u });
    expect(row).toHaveTextContent(/\d+ j de retard/u);
  });
  it('opens one detail at a time under its row, and closes it', async () => {
    openAs('cl', '/echeanciers');
    expect(await screen.findByRole('button', { name: /^SCI Les Tilleuls/u })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: 'Mensualités' })).toBeNull();
    await openPlan('SCI Les Tilleuls');
    const detail = await screen.findByRole('region', { name: 'Détail de l’échéancier de SCI Les Tilleuls' });
    expect(within(detail).getByRole('link', { name: 'Voir le débiteur' })).toHaveAttribute('href', expect.stringMatching(/^\/debiteurs\//u));
    await openPlan('Cabinet Orsay');
    expect(screen.getAllByRole('list', { name: 'Mensualités' })).toHaveLength(1);
    await openPlan('Cabinet Orsay');
    expect(screen.queryByRole('list', { name: 'Mensualités' })).toBeNull();
  });
  it('asks which debtor a new plan is for, never one with a plan still open', async () => {
    openAs('cl', '/echeanciers?onglet=clos');
    await userEvent.click(await screen.findByRole('button', { name: /Nouvel échéancier/ }));
    expect(await screen.findByRole('radio', { name: /Atelier Mistral/ })).not.toBeChecked();
    expect(screen.queryByRole('radio', { name: /Bâtiplus SAS/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Continuer' })).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: /Atelier Mistral/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continuer' }));
    expect(await screen.findByLabelText(/Le débiteur peut payer, par mois/)).toBeVisible();
    // Left without sending: the tab of the page stays.
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('tab', { name: /Clos/, selected: true })).toBeVisible();
  });
});

describe('the reminder of an installment, refused as the API (question 221)', () => {
  beforeEach(resetCases);
  afterEach(() => {
    resetCases();
    resetSettings();
  });
  const remind = async (account: string, plan: string, number: number, amount: number) => {
    const response = await call(account, `/payment-plans/${plan}/reminder`, { number, amount });
    return [response.status, response.status === 204 ? null : ((await response.json()) as unknown)];
  };
  it('for the plan, its installment and its case, then the service', async () => {
    // The plan of a case one does not read does not exist; the Director only reads that of someone else.
    expect(await remind('hb', 'p1', 3, 351_700)).toEqual([404, { code: 'NOT_FOUND' }]);
    expect(await remind('ad', 'p1', 3, 351_700)).toEqual([403, { code: 'FORBIDDEN' }]);
    // Waiting for the creditor: nothing to recall yet. In default, the plan still runs.
    expect(await remind('cl', 'p5', 1, 370_000)).toEqual([409, { code: 'NO_NEXT_INSTALLMENT' }]);
    expect(await remind('cl', 'p3', 2, 445_000)).toEqual([204, null]);
    // Nothing asks a case in litigation for an installment.
    expect((await call('cl', '/cases/litigation', { ids: ['orsay'], reason: 'Échéancier abandonné', consentReceived: true })).status).toBe(204);
    expect(await remind('cl', 'p2', 3, 370_000)).toEqual([409, { code: 'CASE_DISPUTED' }]);
    // The installment confirmed, before the key of Resend.
    expect((await call('ad', '/secrets/k-resend/revoke', {})).status).toBe(204);
    expect(await remind('cl', 'p1', 4, 351_700)).toEqual([409, { code: 'INSTALLMENT_CHANGED' }]);
    expect(await remind('cl', 'p1', 3, 351_700)).toEqual([409, { code: 'SERVICE_NOT_READY' }]);
  });
  it('beyond the cap of the debtor, without override, and outside the hours before that', async () => {
    expect(await remind('cl', 'p1', 3, 351_700)).toEqual([204, null]);
    expect(await remind('cl', 'p1', 3, 351_700)).toEqual([204, null]);
    expect(await remind('cl', 'p1', 3, 351_700)).toEqual([409, { code: 'CONTACT_CAP' }]);
    // Wednesday 25/11/2026 at 10:30, when every simulated e-mail leaves: no e-mail on Wednesdays any more.
    const { version } = (await (await call('ad', '/settings/firm/relances')).json()) as { version: number };
    expect((await call('ad', `/settings/firm/relances?version=${version}`, { 'send-wed': '' }, 'PUT')).status).toBe(204);
    expect(await remind('cl', 'p1', 3, 351_700)).toEqual([409, { code: 'OUTSIDE_HOURS' }]);
  });
});

describe('uncertain sendings', () => {
  it('lets the manager note an uncertain e-mail as sent, after a confirmation', async () => {
    openAs('cl', '/relances');
    expect(await screen.findByText('2 envois incertains', {}, { timeout: 5000 })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Partie : Bâtiplus SAS, Relance par e-mail, niveau 2' }));
    const dialog = await inDialog();
    expect(dialog.getByText(wholeText('SIRET 512 334 871 00088'))).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Noter comme parti' }));
    expect(await screen.findByText('Envoi à Bâtiplus SAS noté comme parti.')).toBeVisible();
    expect(await screen.findByText('1 envoi incertain')).toBeVisible();
  });
  it('tells that a registered letter noted as sent is not the first letter', async () => {
    openAs('cl', '/relances');
    await userEvent.click(await screen.findByRole('button', { name: 'Partie : Bâtiplus SAS, Courrier recommandé, mise en demeure' }, { timeout: 5000 }));
    const dialog = await inDialog();
    expect(dialog.getByText('MySendingBox')).toBeVisible();
    expect(dialog.getByText(/ne vaut pas premier courrier/)).toBeVisible();
  });
  it('is neither shown nor decided by a claims officer', async () => {
    expect((await call('hb', '/sendings/uncertain')).status).toBe(403);
    expect((await call('hb', '/sendings/u1/settlement', { outcome: 'SENT' }, 'PUT')).status).toBe(403);
    openAs('hb', '/relances');
    expect(await screen.findByRole('heading', { name: 'Relances' })).toBeVisible();
    expect(screen.queryByText(/envoi incertain/)).toBeNull();
  });
});

describe('litigation', () => {
  it('confirms the next step with its summary', async () => {
    openAs('cl', '/contentieux');
    await userEvent.click(await screen.findByRole('button', { name: 'Passer à : Injonction de payer' }));
    const dialog = await inDialog();
    expect(dialog.getByText(wholeText('Charpentes Bellet · SIRET 607 529 179 00006'))).toBeVisible();
    expect(dialog.getByText('Injonction de payer')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Confirmer l’étape' }));
    expect(await screen.findByText('Étape enregistrée : Injonction de payer.')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Passer à : Titre exécutoire' })).toBeVisible();
    expect(screen.getByText('Contentieux : Injonction de payer')).toBeVisible();
  });
  it('goes from the enforceable title to closing, without « Exécution forcée » (03/12/2026)', async () => {
    openAs('cl', '/contentieux');
    const tabs = await screen.findByRole('tablist', { name: 'Étape de la procédure' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent?.replace(/\d+/gu, '').trim()),
    ).toEqual(['Toutes', 'Mise en demeure', 'Injonction de payer', 'Titre exécutoire', 'Clos']);
    expect(screen.queryByText(/Exécution forcée/u)).toBeNull();
  });
  it('asks for the agreement of the creditor before any step, with a box to tick', async () => {
    openAs('cl', '/contentieux');
    await userEvent.click(await screen.findByRole('button', { name: /Garage Valmont/ }));
    expect(screen.queryByRole('button', { name: /^Passer à/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Noter l’accord du créancier' }));
    const dialog = await inDialog();
    expect(dialog.getByRole('button', { name: 'Noter l’accord' })).toBeDisabled();
    await userEvent.click(dialog.getByLabelText('Accord écrit du créancier reçu'));
    await userEvent.click(dialog.getByRole('button', { name: 'Noter l’accord' }));
    expect(await screen.findByText('Accord du créancier noté.')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Passer à : Injonction de payer' })).toBeVisible();
  });
  it('closes a procedure with its outcome and saves the court and the partner', async () => {
    openAs('cl', '/contentieux');
    const court = await screen.findByLabelText(/Juridiction/);
    await userEvent.clear(court);
    await userEvent.type(court, 'Tribunal de commerce de Paris');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Juridiction et intervenant enregistrés.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Clore la procédure' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Irrécouvrable')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Clore la procédure' }));
    expect(await screen.findByText('Procédure close : irrécouvrable.')).toBeVisible();
  });
  it('transfers a case from a window, most overdue first, after a confirmation (21/12/2026)', async () => {
    resetCases();
    openAs('cl', '/contentieux');
    await userEvent.click(await screen.findByRole('button', { name: /Transférer un dossier/u }));
    const window = within(await screen.findByRole('dialog', { name: 'Transférer un dossier au contentieux' }));
    const cards = await window.findAllByRole('radio');
    expect(window.getByText('Les plus en retard')).toBeVisible();
    expect(window.getByRole('button', { name: 'Transférer au contentieux' })).toBeDisabled();
    await userEvent.click(cards[0]!);
    await userEvent.type(window.getByLabelText(/Motif du passage en contentieux/u), 'Promesses non tenues');
    await userEvent.click(window.getByRole('checkbox', { name: /^Accord écrit du créancier reçu/u }));
    await userEvent.click(window.getByRole('button', { name: 'Transférer au contentieux' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Promesses non tenues')).toBeVisible();
    expect(dialog.getByText('Reçu')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Passer en contentieux' }));
    expect(await screen.findByText(/est transmis au contentieux\./u)).toBeVisible();
    expect(screen.queryByRole('dialog', { name: 'Transférer un dossier au contentieux' })).toBeNull();
  });
  it('does not offer a case already in litigation', async () => {
    resetCases();
    openAs('cl', '/contentieux');
    await userEvent.click(await screen.findByRole('button', { name: /Transférer un dossier/u }));
    const window = within(await screen.findByRole('dialog', { name: 'Transférer un dossier au contentieux' }));
    await userEvent.type(window.getByLabelText('Dossier'), 'Bellet');
    expect(await window.findByText('Aucun dossier à transférer ne correspond à cette recherche.')).toBeVisible();
  });
  it('is read-only for the Director, scoped for a Claims officer, and keeps the rules of the steps', async () => {
    expect((await call('ad', '/litigation/bellet/stage', { stage: 'PAYMENT_ORDER', version: 1 })).status).toBe(403);
    const { cases } = (await (await call('hb', '/litigation')).json()) as { cases: { id: string }[] };
    expect(cases.map((item) => item.id)).toEqual(['fabre', 'pixelia']);
    expect((await call('dev', '/litigation')).status).toBe(200);
    expect((await call('hb', '/litigation/bellet/consent', { version: 1 })).status).toBe(404);
    expect((await call('cl', '/litigation/valmont/stage', { stage: 'PAYMENT_ORDER', version: 1 })).status).toBe(409);
    expect((await call('cl', '/litigation/bellet/stage', { stage: 'ENFORCEABLE_TITLE', version: 1 })).status).toBe(409);
    expect((await call('cl', '/litigation/bellet/stage', { stage: 'PAYMENT_ORDER', version: 7 })).status).toBe(409);
    expect((await call('cl', '/litigation/morin', { court: '', partnerName: '', version: 1 }, 'PUT')).status).toBe(409);
  });
});

describe('reminders', () => {
  it('warns about contact limits and undoes a postponement', async () => {
    openAs('cl', '/relances');
    expect(await screen.findByText('1 relance hors des limites de contact', {}, { timeout: 5000 })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Reporter : Fromagerie Durand' }));
    expect(await screen.findByText(/reportée au 22\/11\/2026/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByRole('button', { name: 'Reporter : Fromagerie Durand' })).toBeVisible();
  });
  it('changes a reminder planned by hand, then deletes it after its summary (19/12/2026)', async () => {
    openAs('cl', '/relances');
    const [edit] = await screen.findAllByRole('button', { name: /^Modifier la relance : / }, { timeout: 5000 });
    const debtor = edit!.getAttribute('aria-label')!.replace('Modifier la relance : ', '');
    await userEvent.click(edit!);
    const form = within(await screen.findByRole('form', { name: 'Modifier la relance' }));
    await userEvent.click(form.getByRole('button', { name: 'Courrier / LRAR' }));
    await userEvent.clear(form.getByLabelText(/^Objet/u));
    await userEvent.click(form.getByRole('button', { name: 'Enregistrer' }));
    expect(await form.findByText('Indiquez l’objet de la relance.')).toBeVisible();
    await userEvent.type(form.getByLabelText(/^Objet/u), 'Courrier de rappel du solde');
    await userEvent.click(form.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Relance modifiée.')).toBeVisible();
    expect(await screen.findByText(/Courrier de rappel du solde/u)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: `Supprimer la relance : ${debtor}` }));
    const dialog = await inDialog();
    expect(dialog.getByText('Courrier de rappel du solde')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Supprimer' }));
    expect(await screen.findByText('Relance supprimée.')).toBeVisible();
    expect(screen.queryByText(/Courrier de rappel du solde/u)).toBeNull();
  });
  it('notes a reminder as done without ever saying it left, and filters by type (27/12/2026)', async () => {
    openAs('cl', '/relances');
    await userEvent.click(await screen.findByRole('button', { name: 'Marquer comme faite : Atelier Mistral' }, { timeout: 5000 }));
    const dialog = await inDialog();
    expect(dialog.getByText(/^Rien n’est envoyé/u)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Marquer comme faite' }));
    expect(await screen.findByText('Relance marquée comme faite.')).toBeVisible();
    expect(screen.queryByText('Relance envoyée.')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^E-mail/ }));
    expect(screen.queryByText('Répondre à la contestation')).toBeNull();
  });
  it('« Envoyer » opens the window of a reminder on the case, where it really leaves (27/12/2026)', async () => {
    openAs('cl', '/relances');
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer : Atelier Mistral' }, { timeout: 5000 }));
    expect(await screen.findByRole('button', { name: 'Envoyer la relance' }, { timeout: 5000 })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Atelier Mistral' })).toBeVisible();
  });
  it('leads to the letter page from its head (27/12/2026)', async () => {
    openAs('cl', '/relances');
    await userEvent.click(await screen.findByRole('link', { name: 'Rédiger un courrier' }, { timeout: 5000 }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Rédiger un courrier' })).toBeVisible();
  });
  it('shows the day typed in the date field, and the week by the hour', async () => {
    openAs('cl', '/relances');
    const day = await screen.findByLabelText('Jour affiché à droite', {}, { timeout: 5000 });
    await userEvent.clear(day);
    await userEvent.type(day, '25/11/2026');
    expect(await screen.findByRole('heading', { name: 'Mercredi 25 novembre' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Semaine' }));
    expect(await screen.findByText('08 h')).toBeInTheDocument();
    expect(screen.getByText('Horaires')).toBeInTheDocument();
  });
  it('shows one day by the hour, and goes from one day to the next (05/12/2026)', async () => {
    openAs('cl', '/relances');
    await userEvent.click(await screen.findByRole('button', { name: 'Jour' }, { timeout: 5000 }));
    expect(await screen.findByText('08 h')).toBeInTheDocument();
    expect(screen.getByText('Samedi 21 novembre 2026')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Jour suivant' }));
    expect(await screen.findByText('Dimanche 22 novembre 2026')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Dimanche 22 novembre' })).toBeVisible();
  });
  it('hides other officers’ reminders', async () => {
    const { items } = (await (await call('hb', '/reminders')).json()) as { items: { officerId: string }[] };
    expect(new Set(items.map((item) => item.officerId))).toEqual(new Set(['hb']));
    expect((await call('hb', '/reminders/r0', { done: true }, 'PUT')).status).toBe(403);
  });
});
describe('what the debtor can pay (22/12/2026)', () => {
  it('gives the number of installments, and says when no plan is long enough', async () => {
    openAs('cl', '/debiteurs/demo?onglet=echeancier');
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier le plan' }));
    const amount = await screen.findByLabelText(/Le débiteur peut payer, par mois/);
    const offer = screen.getByRole('status', { name: 'Échéancier proposé' });
    await userEvent.type(amount, '5000');
    expect(offer).toHaveTextContent(/^6 × |^5 × /u);
    expect(screen.getByText(/mensualités suffisent\./)).toBeVisible();
    await userEvent.clear(amount);
    await userEvent.type(amount, '1');
    expect(screen.getByText(/Même en 24 mensualités, il faudrait/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /^12 mois/ }));
    // The last installment takes the cents left over.
    expect(offer).toHaveTextContent(/^11 × .* puis /u);
  });
});
