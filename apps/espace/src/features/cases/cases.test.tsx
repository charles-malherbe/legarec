import { formatCents, type CaseDetail } from '@legarec/contracts';
import { PUBLIC_DATA } from '@legarec/platform';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { resetCalls } from '../../mocks/routes/calls';
import { addressChecks, assistant, changedDetails, checkedEmails, resetCases } from '../../mocks/routes/cases';
import { creditorFacts } from '../../mocks/routes/creditorFacts';
import { resetSettings } from '../../mocks/routes/settings';
import { ALL_DELEGATIONS, state } from '../../mocks/state';
import { clickToCallNumbers, linkedIdentifiers, wholeText } from '../../../../../packages/ui/src/testing';
import { call, openAs, mockApi } from '../../testing';

const server = mockApi();
beforeEach(() => {
  resetCases();
  resetCalls();
});
const confirmWith = async (label: string | RegExp) => userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: label }));
const searchBody = '/cases/search?creditor=all&status=all&age=all&officer=all&page=1&size=25';
/** The sheet « Promesse de paiement » of a call on the case, for that day (question 218). */
const promiseSheet = (date: string) => ({
  outcome: 'PROMISE_TO_PAY',
  tcxCode: 'PROMESSE',
  interlocutor: 'Comptabilité',
  notes: '',
  promise: { amount: 120_000, date, method: 'TRANSFER', invoices: ['F-2026-0712'] },
  alreadyPaid: null,
  dispute: null,
  absent: null,
  months: null,
  recall: null,
  announced: true,
  sendRecap: false,
});

describe('case access', () => {
  it('filters lists by role on the API', async () => {
    const names = async (account: string) =>
      ((await (await call(account, searchBody, { query: '' })).json()) as { items: { name: string }[] }).items.map((item) => item.name);
    expect(await names('hb')).toEqual(['Groupe Hélio', 'Atelier Mistral', 'Imprimerie Castel']);
    expect(await names('cl')).not.toContain('Hôtel Lagarde');
    expect(await names('cl')).toContain('Paul Meunier');
    expect(await names('ad')).toHaveLength(10);
    // The Developer reads every case, as the Director, without any delegation (19/12/2026).
    expect(await names('dev')).toEqual(await names('ad'));
  });
  it('refuses every change outside the role', async () => {
    expect((await call('ad', '/cases/demo')).status).toBe(200);
    for (const [path, body] of [
      ['/cases/demo/reminders', { channel: 'EMAIL', template: 'FRIENDLY', recipient: 'compta@batiplus.example', message: 'Bonjour' }],
      ['/cases/demo/payments', { method: 'TRANSFER', amount: 10000, receivedOn: '2026-11-24', label: 'Virement', reconciled: true }],
      ['/cases/demo/access-code/regenerate', { version: 1 }],
      ['/cases/demo/portal-messages', { text: 'Bonjour' }],
    ] as const)
      expect((await call('ad', path, body)).status).toBe(403);
    const friendly = (...ids: string[]) => ({ items: ids.map((id) => ({ id, template: 'FRIENDLY' })) });
    expect((await call('ad', '/cases/reminders', friendly('demo'))).status).toBe(403);
    expect((await call('ad', '/cases/reminders/preview', { ids: ['demo'] })).status).toBe(403);
    expect((await call('ad', '/cases/reminders', friendly('lagarde'))).status).toBe(200);
    // A case of someone else answers as one that does not exist, and stops the whole.
    expect((await call('hb', '/cases/reminders', friendly('helio', 'demo'))).status).toBe(404);
    expect((await call('hb', '/cases/reminders/preview', { ids: ['helio', 'demo'] })).status).toBe(404);
    // Refused, unlike a case that does not exist (question 141).
    expect((await call('hb', '/cases/demo')).status).toBe(403);
    expect((await call('hb', '/cases/inconnu')).status).toBe(404);
    expect((await call('hb', '/cases/assign', { ids: ['helio'], officerId: 'hb' })).status).toBe(403);
    // The Developer acts in his own name, without any delegation (19/12/2026).
    expect((await call('dev', '/cases/demo')).status).toBe(200);
    expect((await call('dev', '/cases/demo/portal-messages', { text: 'Bonjour' })).status).toBe(204);
  });
  it('shows the Director a read-only file, whose history says nothing of the reading (30/12/2026)', async () => {
    openAs('ad', '/debiteurs/demo?onglet=historique');
    expect(await screen.findByText('Lecture seule')).toBeVisible();
    for (const name of ['Enregistrer un paiement', 'Envoyer une relance', 'Appeler', /code d’accès/, /RGPD/])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(await screen.findByText('Dossier ouvert')).toBeVisible();
    expect(screen.queryByText('Dossier consulté')).toBeNull();
  });
  it('filters the history by what an action is about (30/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo?onglet=historique');
    const filter = await screen.findByLabelText('Afficher');
    expect(screen.getByText('Dossier ouvert')).toBeVisible();
    expect(
      within(filter)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Toutes les actions (6)', 'Relances et courriers (2)', 'Appels (2)', 'Vie du dossier (2)']);
    await userEvent.selectOptions(filter, 'REMINDERS');
    expect(screen.getByText('Relance n°2 envoyée par e-mail')).toBeVisible();
    expect(screen.queryByText('Dossier ouvert')).toBeNull();
    expect(screen.queryByText('Appel sans réponse')).toBeNull();
  });
});

describe('the payments of the Developer, in his own name (19/12/2026)', () => {
  const cheque = { method: 'CHEQUE', amount: 25000, chequeNumber: '7654321', bank: 'Banque test', receivedOn: '2026-11-24', depositedOn: null };
  it('records and cashes a payment on a case of an officer, in his own name, as the other actions of the case', async () => {
    openAs('dev', '/debiteurs/helio');
    // The actions of the case, as the manager has them: the plan and the payment among them.
    expect(await screen.findByRole('button', { name: 'Proposer un échéancier' })).toBeVisible();
    expect(screen.queryByText('Pour le compte du Directeur')).toBeNull();
    expect(screen.getByRole('button', { name: 'Envoyer une relance' })).toBeVisible();
    expect(screen.queryByText('Lecture seule')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer un paiement' }));
    await userEvent.type(screen.getByLabelText(/Montant/), '250');
    await userEvent.type(screen.getByLabelText(/Numéro du chèque/), '7654321');
    await userEvent.type(screen.getByLabelText(/Banque/), 'Banque test');
    await userEvent.clear(screen.getByLabelText(/Libellé reçu/));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le paiement' }));
    await confirmWith('Enregistrer le paiement');
    expect(await screen.findByText('Paiement enregistré.')).toBeVisible();
    // His name alone in the history, never the Director's.
    const entry = (await screen.findByText('Paiement enregistré', { selector: 'strong' })).closest('li')!;
    expect(entry).toHaveTextContent('Nora PETIT');
    expect(entry).not.toHaveTextContent('pour le compte de');
    await userEvent.click(screen.getByRole('tab', { name: /Factures/ }));
    const row = (await screen.findByText(wholeText('7654321 · Banque test'))).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Encaissé' }));
    await confirmWith('Confirmer');
    expect(await screen.findByText('Paiement définitif, quittance générée.')).toBeVisible();
  });
  it('offers them on a case of the manager too, without any delegation, and on a case of a Director', async () => {
    const first = openAs('dev', '/debiteurs/demo');
    expect(await screen.findByRole('button', { name: 'Enregistrer un paiement' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Proposer un échéancier' })).toBeVisible();
    expect(screen.queryByText('Pour le compte du Directeur')).toBeNull();
    first.unmount();
    // A case of a Director too (19/12/2026, « sans limite »); the simulation answers as the API.
    const second = openAs('dev', '/debiteurs/lagarde');
    expect(await screen.findByRole('button', { name: 'Enregistrer un paiement' })).toBeVisible();
    expect(screen.queryByText('Lecture seule')).toBeNull();
    second.unmount();
    expect((await call('dev', '/cases/lagarde/payments', cheque)).status).not.toBe(403);
    // Every delegation withdrawn, he still acts on the others.
    state.delegations = [];
    try {
      expect((await call('dev', '/cases/helio/payments', cheque)).status).toBe(204);
    } finally {
      state.delegations = [...ALL_DELEGATIONS];
    }
  });
});

describe('the rest of the Developer, in his own name (19/12/2026)', () => {
  type Detail = {
    history: { title: string; actor: string; onBehalfOf: string | null }[];
    correctable: unknown;
    exchanges: { id: string; recording?: boolean }[];
  };
  const detail = async (id: string) => (await (await call('dev', `/cases/${id}`)).json()) as Detail;
  const details = { siret: '', address: '3 quai Perrache', postalCode: '69002', city: 'Lyon', contactName: '', contactTitle: '' };

  it('opens a case he acts on, and notes what he does there in his own name', async () => {
    expect((await detail('demo')).correctable).not.toBeNull();
    expect((await detail('demo')).exchanges.find((item) => item.id === 'x2')).toMatchObject({ recording: true });
    expect((await call('dev', '/cases/helio/notes', { text: 'Rappeler lundi.' })).status).toBe(204);
    expect((await call('dev', '/cases/helio/debtor-details', details, 'PUT')).status).toBe(204);
    const { history } = await detail('helio');
    for (const title of ['Note', 'Coordonnées du débiteur modifiées'])
      expect(
        history.find((entry) => entry.title === title),
        title,
      ).toMatchObject({ actor: 'Nora Petit', onBehalfOf: null });
    // On a case of a Director too (19/12/2026, « sans limite »).
    expect((await call('dev', '/cases/lagarde/debtor-details', details, 'PUT')).status).not.toBe(403);
  });

  it('reads the reminders, the litigation and the uncertain sendings, and settles these, without any delegation', async () => {
    state.delegations = [];
    try {
      const agenda = (await (await call('dev', '/reminders')).json()) as { items: { canAct: boolean }[] };
      expect(agenda.items.length).toBeGreaterThan(0);
      const litigation = (await (await call('dev', '/litigation')).json()) as { cases: unknown[] };
      expect(litigation.cases.length).toBeGreaterThan(0);
      const uncertain = (await (await call('dev', '/sendings/uncertain')).json()) as { items: { id: string }[] };
      expect(uncertain.items.map((item) => item.id)).toContain('u1');
      expect((await call('dev', '/sendings/u1/settlement', { outcome: 'SENT' }, 'PUT')).status).toBe(204);
    } finally {
      state.delegations = [...ALL_DELEGATIONS];
    }
  });
});

describe('case list', () => {
  it('confirms a litigation transfer with its reason and summary', async () => {
    // Group actions are the Director's (06/12/2026), on the cases they hold.
    await call('cl', '/cases/assign', { ids: ['demo'], officerId: 'ad' });
    openAs('ad', '/debiteurs');
    await userEvent.click(await screen.findByLabelText('Sélectionner Bâtiplus SAS'));
    await userEvent.click(screen.getByRole('button', { name: 'Passer en contentieux' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Passer 1 dossier en contentieux ?' });
    expect(within(dialog).getByText('Bâtiplus SAS')).toBeVisible();
    await userEvent.type(within(dialog).getByLabelText('Motif du passage en contentieux'), 'Promesses non tenues');
    await userEvent.click(within(dialog).getByLabelText(/Accord écrit du créancier reçu/));
    let sent: unknown;
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/cases/litigation'))
        void request
          .clone()
          .json()
          .then((body) => (sent = body));
    });
    await confirmWith('Passer en contentieux');
    expect(await screen.findByText(/transmis au contentieux/)).toBeVisible();
    expect(sent).toMatchObject({ reason: 'Promesses non tenues', consentReceived: true });
  });
  it('offers the colleagues of the firm as they are, to filter and to assign (06/12/2026)', async () => {
    await call('cl', '/cases/assign', { ids: ['demo'], officerId: 'ad' });
    openAs('ad', '/debiteurs');
    await userEvent.click(await screen.findByLabelText('Sélectionner Bâtiplus SAS'));
    const button = await screen.findByRole('button', { name: 'Attribuer à…' });
    // One button only (22/12/2026): no « Attribuer » beside it.
    expect(screen.queryByRole('button', { name: 'Attribuer' })).toBeNull();
    await userEvent.click(button);
    const menu = await screen.findByRole('menu');
    expect(await within(menu).findByRole('menuitem', { name: 'Hugo BENALI' })).toBeVisible();
    const names = within(menu)
      .getAllByRole('menuitem')
      .map((option) => option.textContent);
    // No colleague of the demonstration that has no account (« Thomas Giraud »), and not oneself twice.
    expect(names).toEqual(['Moi-même', 'Camille LAURENT', 'Hugo BENALI', 'Sarah MOREL']);
    let sent: unknown;
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/cases/assign'))
        void request
          .clone()
          .json()
          .then((body) => (sent = body));
    });
    // Going through the names with the arrows assigns nothing; choosing one does.
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(sent).toBeUndefined();
    // One case: at once, with « Annuler » (06/12/2026).
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Hugo BENALI' }));
    await waitFor(() => expect(sent).toMatchObject({ ids: ['demo'], officerId: 'hb' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await screen.findByText('1 dossier attribué à Hugo BENALI.')).toBeVisible();
    const toast = screen.getAllByRole('status').find((node) => node.hasAttribute('data-tone'))!;
    await userEvent.click(within(toast).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(sent).toMatchObject({ ids: ['demo'], officerId: 'ad' }));
  });

  it("are the Director's alone, and ask first from 10 items (06/12/2026)", async () => {
    const { BIG_GROUP } = await import('../../shared/groupAction');
    expect(BIG_GROUP).toBe(10);
    // Below: a manager without the administrative delegation sees no group action.
    state.delegations = [];
    try {
      openAs('cl', '/debiteurs');
      expect(await screen.findByText('Bâtiplus SAS')).toBeVisible();
      expect(screen.queryByLabelText('Sélectionner Bâtiplus SAS')).toBeNull();
    } finally {
      state.delegations = [...ALL_DELEGATIONS];
    }
  });

  it('lets the manager with the administrative delegation assign the cases they read, and nothing else (07/12/2026)', async () => {
    openAs('cl', '/debiteurs');
    await userEvent.click(await screen.findByLabelText('Sélectionner Bâtiplus SAS'));
    const bar = screen.getByRole('region', { name: 'Actions groupées' });
    expect(within(bar).queryByRole('button', { name: 'Envoyer une relance' })).toBeNull();
    expect(within(bar).queryByRole('button', { name: 'Passer en contentieux' })).toBeNull();
    let sent: unknown;
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/cases/assign'))
        void request
          .clone()
          .json()
          .then((body) => (sent = body));
    });
    await userEvent.click(within(bar).getByRole('button', { name: 'Attribuer à…' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Hugo BENALI' }));
    await waitFor(() => expect(sent).toMatchObject({ ids: ['demo'], officerId: 'hb' }));
    expect(await screen.findByText('1 dossier attribué à Hugo BENALI.')).toBeVisible();
  });

  it('confirms grouped reminders level by level, sends what was confirmed, and keeps the cases left out selected', async () => {
    await call('cl', '/cases/assign', { ids: ['demo', 'meunier'], officerId: 'ad' });
    openAs('ad', '/debiteurs');
    await userEvent.click(await screen.findByLabelText('Sélectionner Bâtiplus SAS'));
    await userEvent.click(screen.getByLabelText('Sélectionner Paul MEUNIER'));
    let sent: unknown;
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/cases/reminders'))
        void request
          .clone()
          .json()
          .then((body) => (sent = body));
    });
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer une relance' }));
    // Only the debtors who will receive one are counted and named; the level is said, and who is left out.
    const dialog = await screen.findByRole('alertdialog', { name: 'Envoyer une relance à 1 débiteur ?' });
    expect(within(dialog).getByText('Bâtiplus SAS')).toBeVisible();
    expect(within(dialog).getByText('1 rappel amiable')).toBeVisible();
    expect(within(dialog).getByText('1 non envoyé : les relances par e-mail ne s’adressent pas à un particulier (1)')).toBeVisible();
    await confirmWith('Envoyer les relances');
    expect(
      await screen.findByText(
        '1 relance(s) programmée(s) pour envoi immédiat. 1 non envoyé : les relances par e-mail ne s’adressent pas à un particulier (1).',
      ),
    ).toBeVisible();
    expect(sent).toEqual({ items: [{ id: 'demo', template: 'FRIENDLY' }] });
    await waitFor(() => expect(screen.getByLabelText('Sélectionner Bâtiplus SAS')).not.toBeChecked());
    expect(screen.getByLabelText('Sélectionner Paul MEUNIER')).toBeChecked();
    // Nothing can leave: said at once, without a confirmation.
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer une relance' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Aucune relance ne peut partir. 1 non envoyé : les relances par e-mail ne s’adressent pas à un particulier (1).',
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  it('leaves out a case whose reminder is no longer the one confirmed, and one reminded less than a week ago', async () => {
    const send = async (template: string) => (await call('cl', '/cases/reminders', { items: [{ id: 'demo', template }] })).json() as Promise<unknown>;
    expect(await send('FIRM')).toEqual({ queued: 0, skipped: [{ id: 'demo', reason: 'LEVEL_CHANGED' }] });
    expect(await send('FRIENDLY')).toEqual({ queued: 1, skipped: [] });
    expect(await send('FIRM')).toEqual({ queued: 0, skipped: [{ id: 'demo', reason: 'TOO_SOON' }] });
    expect(await (await call('cl', '/cases/reminders/preview', { ids: ['demo'] })).json()).toEqual({
      items: [{ id: 'demo', template: null, reason: 'TOO_SOON' }],
    });
  });
  it('suspends the reminders of a case under a respected plan, and every one without a valid key of Resend, as the API', async () => {
    const email = { channel: 'EMAIL', template: 'FRIENDLY', recipient: 'contact@orsay.example', message: 'Bonjour' };
    // Cabinet Orsay pays its plan on time (question 218).
    expect(await (await call('cl', '/cases/reminders/preview', { ids: ['orsay'] })).json()).toEqual({
      items: [{ id: 'orsay', template: null, reason: 'PLAN_RESPECTED' }],
    });
    expect(await (await call('cl', '/cases/orsay/reminders', email)).json()).toEqual({ code: 'PLAN_RESPECTED' });
    // The key of Resend revoked by the Director: nothing is asked of the service.
    expect((await call('ad', '/secrets/k-resend/revoke', {})).status).toBe(204);
    try {
      expect(await (await call('cl', '/cases/reminders/preview', { ids: ['demo'] })).json()).toEqual({
        items: [{ id: 'demo', template: null, reason: 'SERVICE_NOT_READY' }],
      });
      const answer = await call('cl', '/cases/demo/reminders', { ...email, recipient: 'compta@batiplus.example' });
      expect([answer.status, await answer.json()]).toEqual([409, { code: 'SERVICE_NOT_READY' }]);
    } finally {
      resetSettings();
    }
  });
  it('has no search field of its own, the one of the top bar is enough (28/12/2026), and covers the error state', async () => {
    openAs('cl', '/debiteurs');
    expect(await screen.findByRole('tab', { name: /Contestés/ })).toBeVisible();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByPlaceholderText('Débiteur, SIRET, facture…')).toBeNull();
    // One search on the page: the button of the top bar, which names what it finds.
    expect(screen.getAllByRole('search')).toHaveLength(1);
    expect(within(screen.getByRole('search')).getByRole('button', { name: /Rechercher dans Legarec/ })).toBeVisible();
    server.use(http.post('/api/cases/search', () => HttpResponse.json({}, { status: 500 })));
    await userEvent.click(screen.getByRole('tab', { name: /Contestés/ }));
    expect(await screen.findByText('Impossible de charger les débiteurs', {}, { timeout: 4000 })).toBeVisible();
  });
  it('lets the Collection manager see cases without an officer', async () => {
    openAs('cl', '/debiteurs');
    await userEvent.click(await screen.findByRole('tab', { name: /Sans gestionnaire/ }));
    expect(await screen.findByText('Paul MEUNIER')).toBeVisible();
    expect(screen.getByText('À attribuer')).toBeVisible();
  });
});

describe('case file', () => {
  it('records a payment in cash collected by the creditor, its label filled in with the SIRET', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer un paiement' }));
    expect(screen.getByLabelText(/Libellé reçu/)).toHaveValue('SIRET 512 334 871 00088');
    await userEvent.click(screen.getByRole('tab', { name: 'Encaissé par le créancier' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Moyen de paiement/ }), 'Espèces');
    expect(screen.queryByLabelText(/Numéro du chèque/)).toBeNull();
    await userEvent.type(screen.getByLabelText(/Montant/), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le paiement' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(/sans être reversée. Aucune quittance/u);
    await confirmWith('Enregistrer le paiement');
    await userEvent.click(await screen.findByRole('tab', { name: /Factures/ }));
    const row = (await screen.findByText('Espèces')).closest('tr')!;
    expect(row).toHaveTextContent('Créancier');
    expect(within(row).queryByText('Quittance')).toBeNull();
  });
  it('records a cheque after confirmation, then cancels it when it bounces', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer un paiement' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Enregistrer le paiement' })[0]!);
    expect(screen.getByText('Indiquez un montant.')).toBeVisible();
    await userEvent.type(screen.getByLabelText(/Montant/), '1 500,50');
    await userEvent.type(screen.getByLabelText(/Numéro du chèque/), '1234567');
    await userEvent.type(screen.getByLabelText(/Banque/), 'Banque test');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le paiement' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/1\s500\.50\s€/);
    await confirmWith('Enregistrer le paiement');
    await userEvent.click(await screen.findByRole('tab', { name: /Factures/ }));
    const row = (await screen.findByText(wholeText('1234567 · Banque test · SIRET 512 334 871 00088'))).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Impayé' }));
    const bounce = await screen.findByRole('alertdialog', { name: 'Déclarer ce chèque impayé ?' });
    await userEvent.type(within(bounce).getByLabelText('Motif du rejet'), 'Provision insuffisante');
    await confirmWith('Déclarer impayé');
    await waitFor(() =>
      expect(within(screen.getByText(wholeText('1234567 · Banque test · SIRET 512 334 871 00088')).closest('tr')!).getByText('Impayé')).toBeVisible(),
    );
  });
  it('sends a reminder after a confirmation with its summary, as codes, and says why one is refused', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer une relance' }));
    const sent: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/cases/demo/reminders'))
        void request
          .clone()
          .json()
          .then((body) => sent.push(body));
    });
    // By SMS (07/12/2026): the published template, nothing typed, to a mobile of the case; never a formal notice.
    expect(await screen.findByLabelText('Canal')).toHaveValue('EMAIL');
    expect(screen.queryByLabelText('Message')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Canal'), 'SMS');
    expect(screen.queryByLabelText('Message')).toBeNull();
    expect(screen.getByText(/^Par SMS, la relance part avec le texte du modèle « Relance SMS J\+21 »/u)).toBeVisible();
    expect(screen.getByLabelText('Destinataire')).toHaveValue('06 12 48 77 03');
    await userEvent.selectOptions(screen.getByLabelText('Modèle'), 'FORMAL_NOTICE');
    expect(screen.getByText('Une mise en demeure ne part pas par SMS : choisissez l’e-mail ou le courrier recommandé.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Envoyer la relance' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Modèle'), 'FIRM');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la relance' }));
    const texted = await screen.findByRole('alertdialog', { name: 'Envoyer cette relance ?' });
    expect(within(texted).getByText('Modèle « Relance SMS J+21 » en service, avec « STOP : répondez STOP »')).toBeVisible();
    expect(within(texted).getByText('06 12 48 77 03')).toBeVisible();
    await userEvent.click(within(texted).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    // By e-mail, to an address of the case.
    await userEvent.selectOptions(screen.getByLabelText('Canal'), 'EMAIL');
    expect(screen.getByLabelText('Modèle')).toHaveDisplayValue('Niveau 2 : deuxième rappel');
    // What the debtor will read, before it leaves (30/12/2026): the subject, then the whole message, its code masked.
    expect(await screen.findByText('Deuxième rappel : dossier en voie de contentieux')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Aperçu de l’e-mail' }));
    const seen = await screen.findByRole('dialog', { name: 'Aperçu de l’e-mail' });
    expect(
      within(seen)
        .getByTitle(/^E-mail de relance à /u)
        .getAttribute('srcdoc'),
    ).toMatch(/Total facture[\s\S]*••••/u);
    await userEvent.click(within(seen).getByRole('button', { name: 'Fermer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la relance' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Envoyer cette relance ?' });
    expect(within(dialog).getByText('Niveau 2 : deuxième rappel')).toBeVisible();
    expect(within(dialog).getByText('Deuxième rappel : dossier en voie de contentieux')).toBeVisible();
    expect(within(dialog).getByText('E-mail')).toBeVisible();
    // What the e-mail of this level announces: the principal and the indemnities, without the interest of a formal notice.
    const shown = (await (await call('cl', '/cases/demo')).json()) as { principal: number; fees: number; interest: number };
    expect(shown.interest).toBeGreaterThan(0);
    expect(within(dialog).getByText('Montant').parentElement?.textContent).toBe(`Montant${formatCents(shown.principal + shown.fees, { decimals: 'always' })}`);
    await confirmWith('Envoyer la relance');
    expect(await screen.findByText('Relance envoyée.')).toBeVisible();
    expect(sent.map((body) => (body as { channel: string; template: string }).channel)).toEqual(['EMAIL']);
    expect(sent[0]).toMatchObject({ channel: 'EMAIL', template: 'FIRM', recipient: expect.stringContaining('@') as string });
    // An e-mail leaves with the validated text of its template: it carries no typed text.
    expect(sent[0]).not.toHaveProperty('message');
    // By SMS, only to a mobile of the case, and never a formal notice: refused by the simulated API as by the API.
    expect(await (await call('cl', '/cases/demo/reminders', { channel: 'SMS', template: 'FIRM', recipient: '06 12 34 56 78' })).json()).toEqual({
      code: 'UNKNOWN_RECIPIENT',
    });
    expect(await (await call('cl', '/cases/demo/reminders', { channel: 'SMS', template: 'FORMAL_NOTICE', recipient: '06 12 48 77 03' })).json()).toEqual({
      code: 'NOT_AVAILABLE',
    });
    expect((await call('cl', '/cases/demo/reminders', { channel: 'SMS', template: 'FIRM', recipient: '06 12 48 77 03' })).status).toBe(204);
    const history = ((await (await call('cl', '/cases/demo')).json()) as { history: { title: string; detail: string }[] }).history;
    expect(history.some((entry) => entry.title === 'Relance envoyée' && entry.detail === 'SMS · Relance SMS J+21')).toBe(true);
  });
  it('sends a registered letter with the validated text, to the postal address of the case (question 210)', async () => {
    const sent: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/cases/demo/reminders'))
        void request
          .clone()
          .json()
          .then((body) => sent.push(body));
    });
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer une relance' }));
    await userEvent.selectOptions(await screen.findByLabelText('Canal'), 'REGISTERED_LETTER');
    // No typed text: the template of Paramètres › Modèles; the address is that of the case.
    expect(screen.queryByLabelText('Message')).toBeNull();
    expect(screen.getByText(/en lettre recommandée avec accusé de réception, à l’adresse postale du dossier/u)).toBeVisible();
    expect(screen.getByLabelText('Destinataire')).toHaveAttribute('readonly');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la relance' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Envoyer cette relance ?' });
    expect(within(dialog).getByText('Courrier recommandé')).toBeVisible();
    expect(within(dialog).getByText(/ne peut plus être annulée/u)).toBeVisible();
    expect(within(dialog).getByText('Montant')).toBeVisible();
    await confirmWith('Envoyer la relance');
    expect(await screen.findByText('Relance envoyée.')).toBeVisible();
    expect(sent).toEqual([expect.objectContaining({ channel: 'REGISTERED_LETTER', template: 'FIRM' })]);
    expect(sent[0]).not.toHaveProperty('message');
  });
  it('lets the manager override the cap of contacts with a reason (question 214)', async () => {
    const body = { channel: 'EMAIL', template: 'FRIENDLY', recipient: 'compta@batiplus.example' };
    // The cap of the debtor reached (two e-mails a week by default).
    for (let index = 0; index < 2; index += 1) expect((await call('cl', '/cases/demo/reminders', body)).status).toBe(204);
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer une relance' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer la relance' }));
    await confirmWith('Envoyer la relance');
    expect(await screen.findByText('La relance n’est pas partie : le plafond de contacts de ce débiteur est atteint.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Déroger au plafond' }));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Déroger au plafond de contacts ?' }));
    await userEvent.type(dialog.getByLabelText('Motif de la dérogation'), 'Court');
    expect(dialog.getByRole('button', { name: 'Envoyer en dérogation' })).toBeDisabled();
    await userEvent.type(dialog.getByLabelText('Motif de la dérogation'), ' : demande du débiteur');
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer en dérogation' }));
    expect(await screen.findByText('Relance envoyée, en dérogation au plafond de contacts.')).toBeVisible();
  });
  it('says that a promise of payment holds the reminders until its day, and sends once its sheet is taken back (question 218)', async () => {
    expect((await call('cl', '/calls/demo/qualification', promiseSheet('2026-11-30'))).status).toBe(204);
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer une relance' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer la relance' }));
    await confirmWith('Envoyer la relance');
    expect(
      await screen.findByText('La relance n’est pas partie : une promesse de paiement suspend les relances jusqu’à la date promise incluse.'),
    ).toBeVisible();
    // No override: only the cap of contacts has one.
    expect(screen.queryByRole('button', { name: 'Déroger au plafond' })).toBeNull();
    // « Annuler » of the sheet of the call takes the promise back: the reminder leaves.
    expect((await call('cl', '/calls/demo/qualification', undefined, 'DELETE')).status).toBe(204);
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la relance' }));
    await confirmWith('Envoyer la relance');
    expect(await screen.findByText('Relance envoyée.')).toBeVisible();
  });
  it('shows the access code in clear to those who act on the case, and to nobody else', async () => {
    openAs('cl', '/debiteurs/demo');
    expect(await screen.findByText('KXPM')).toBeVisible();
    expect(await (await call('cl', '/cases/demo')).text()).not.toContain('KXPM');
    // With what the debtor types first, and the link of the portal, which shows neither (21/12/2026) and fills the first in (30/12/2026).
    const access = within(screen.getByRole('heading', { name: 'Espace paiement' }).closest<HTMLElement>('section')!);
    expect(access.getByText('Identifiant (SIREN)')).toBeVisible();
    expect(access.getByText('512 334 871')).toBeVisible();
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    await userEvent.click(access.getByRole('button', { name: 'Ouvrir l’espace paiement' }));
    expect(opened).toHaveBeenCalledWith('https://paiement.legarec.fr/demo', '_blank', 'noopener,noreferrer');
    opened.mockRestore();
    // `setup` puts the clipboard of the tests on `navigator`.
    const user = userEvent.setup();
    const copied = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(access.getByRole('button', { name: 'Copier le lien' }));
    expect(copied).toHaveBeenCalledWith('https://paiement.legarec.fr/demo');
    expect(await screen.findByText('Lien copié.')).toBeVisible();
    copied.mockRestore();
    await userEvent.click(screen.getByRole('button', { name: 'Régénérer le code d’accès' }));
    await confirmWith('Régénérer le code');
    expect(await screen.findByText('BRTV')).toBeVisible();
    for (const [account, status] of [
      ['ad', 403],
      ['hb', 404],
      ['dev', 200],
    ] as const)
      expect((await call(account, '/cases/demo/access-code')).status).toBe(status);
  });
  it('lets the manager correct the debtor in all its cases, after a confirmation (question 138)', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier le débiteur' }));
    const name = screen.getByLabelText(/Nom du débiteur/);
    await userEvent.clear(name);
    await userEvent.type(name, 'Bâti Plus Rénovation');
    // The address of the case too (06/12/2026), in the same confirmation.
    const city = screen.getByLabelText(/^Ville/);
    await userEvent.clear(city);
    await userEvent.type(city, 'Villeurbanne');
    await userEvent.click(screen.getAllByRole('button', { name: 'Modifier le débiteur' }).at(-1)!);
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Villeurbanne')).toBeVisible();
    await confirmWith('Modifier le débiteur');
    expect(await screen.findByText('Débiteur modifié.')).toBeVisible();
    expect(await screen.findByText(/Villeurbanne/)).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Bâti Plus Rénovation' })).toBeVisible();
    // Neither an officer.
    expect((await call('hb', '/cases/demo/debtor', { kind: 'COMPANY', name: 'X', seen: 'Bâti Plus Rénovation' }, 'PUT')).status).toBe(403);
  });
  it('changes a debtor in a window that says what the change reaches, and loses nothing typed (30/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier le débiteur' }));
    const form = within(await screen.findByRole('dialog', { name: 'Modifier le débiteur' }));
    expect(form.getByRole('region', { name: 'Dans tous ses dossiers' })).toContainElement(form.getByLabelText(/^Nom du débiteur/));
    expect(form.getByRole('region', { name: 'Dans ce dossier seulement' })).toContainElement(form.getByLabelText(/^Adresse/));
    expect(form.getByRole('button', { name: 'Modifier le débiteur' })).toBeDisabled();
    await userEvent.clear(form.getByLabelText(/^SIRET/));
    await userEvent.click(form.getByRole('button', { name: 'Modifier le débiteur' }));
    await waitFor(() => expect(form.getByLabelText(/^SIRET/)).toHaveFocus());
    await userEvent.click(form.getByRole('button', { name: 'Fermer' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Quitter sans enregistrer' }));
    await waitFor(() => expect(screen.queryByLabelText(/^Nom du débiteur/)).toBeNull());
  });
  it('keeps a note in the team, or writes it for the creditor too once confirmed (21/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo?onglet=historique');
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter une note' }));
    expect(screen.getByRole('checkbox', { name: /^Visible aussi du créancier/u })).not.toBeChecked();
    await userEvent.type(screen.getByLabelText(/^Note/u), 'Rappeler lundi.');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter la note' }));
    expect(await screen.findByText('Note ajoutée à l’historique.')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter une note' }));
    await userEvent.type(screen.getByLabelText(/^Note/u), 'Virement annoncé.');
    await userEvent.click(screen.getByRole('checkbox', { name: /^Visible aussi du créancier/u }));
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter la note' }));
    expect(within(await screen.findByRole('alertdialog')).getByText('Matériaux Delta')).toBeVisible();
    await confirmWith('Ajouter la note');
    expect(await screen.findByText('Note ajoutée : le créancier peut la lire.')).toBeVisible();
    expect(await screen.findByText('Note visible du créancier')).toBeVisible();
  });
  it('proposes a summary of the conversation for the note, kept only once added (29/12/2026)', async () => {
    const sent: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST' && request.url.endsWith('/notes'))
        void request
          .clone()
          .json()
          .then((body) => sent.push(body));
    });
    onTestFinished(() => void server.events.removeAllListeners());
    openAs('cl', '/debiteurs/demo?onglet=historique');
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter une note' }));
    const form = within(screen.getByRole('form', { name: 'Ajouter une note' }));
    const suggestion = () => within(screen.getByRole('region', { name: 'Résumé de la conversation' }));
    await userEvent.type(form.getByLabelText(/^Note/u), 'Mon texte');
    await userEvent.click(form.getByRole('button', { name: 'Résumer la conversation avec l’IA' }));
    expect(await form.findByText(/^Le débiteur reconnaît la créance/u)).toBeVisible();
    expect(form.getByLabelText(/^Note/u)).toHaveValue('Mon texte');
    await userEvent.click(suggestion().getByRole('button', { name: 'Appliquer' }));
    expect((form.getByLabelText(/^Note/u) as HTMLTextAreaElement).value).toMatch(/^Le débiteur reconnaît la créance/u);
    await userEvent.click(suggestion().getByRole('button', { name: 'Annuler' }));
    expect(form.getByLabelText(/^Note/u)).toHaveValue('Mon texte');
    await userEvent.click(suggestion().getByRole('button', { name: 'Appliquer' }));
    expect(sent).toEqual([]);
    await userEvent.click(form.getByRole('button', { name: 'Ajouter la note' }));
    expect(await screen.findByText('Note ajoutée à l’historique.')).toBeVisible();
    expect(sent).toMatchObject([{ visibleToCreditor: false, draft: { applied: true } }]);
  });
  it('says why the summary cannot be asked while the firm keeps it off (29/12/2026)', async () => {
    assistant.notes = false;
    onTestFinished(() => void (assistant.notes = true));
    openAs('cl', '/debiteurs/demo?onglet=historique');
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter une note' }));
    expect(screen.getByRole('button', { name: 'Résumer la conversation avec l’IA' })).toBeDisabled();
    expect(screen.getByText(/« Notes de suivi » s’active dans Paramètres › Assistant IA/u)).toBeVisible();
  });
  it('refuses a case of someone else, and does not find an unknown one (question 141)', async () => {
    const first = openAs('hb', '/debiteurs/demo');
    expect(await screen.findByText(/Ce dossier est suivi par un autre collaborateur/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Accès réservé' })).toBeVisible();
    first.unmount();
    openAs('hb', '/debiteurs/inconnu');
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeVisible();
  });
  it('shows the access code read only once the case is closed (question 140)', async () => {
    openAs('hb', '/debiteurs/castel');
    expect(await screen.findByText('Dossier clos : le code ne peut plus être régénéré d’ici.')).toBeVisible();
    expect(screen.getByText('KXPM')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Régénérer le code d’accès' })).toBeNull();
  });
  it('says that a code can no longer be read, and draws another one', async () => {
    server.use(
      http.get(
        '/api/cases/demo/access-code',
        () => HttpResponse.json({ code: null, version: 1, closed: false, identifier: null, portalUrl: 'https://paiement.legarec.fr' }),
        { once: true },
      ),
    );
    openAs('cl', '/debiteurs/demo');
    expect(await screen.findByText('Illisible : régénérez-le')).toBeVisible();
    expect(screen.getByText('SIREN à compléter')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Régénérer le code d’accès' }));
    await confirmWith('Régénérer le code');
    expect(await screen.findByText('BRTV')).toBeVisible();
  });
  it('does not replace the code that a colleague has just given', async () => {
    openAs('cl', '/debiteurs/demo');
    expect(await screen.findByText('KXPM')).toBeVisible();
    await call('cl', '/cases/demo/access-code/regenerate', { version: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Régénérer le code d’accès' }));
    await confirmWith('Régénérer le code');
    expect(await screen.findByText(/Le code vient de changer/)).toBeVisible();
    expect(await screen.findByText('BRTV')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  it('replies to the debtor portal and shows proofs of delivery', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('tab', { name: /Échanges/ }));
    expect(screen.getByText('non vérifié')).toBeVisible();
    expect(screen.getByText('Accusé de réception reçu')).toBeVisible();
    await userEvent.type(screen.getByLabelText('Répondre dans l’espace paiement'), 'Bien reçu, merci.');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la réponse' }));
    await confirmWith('Envoyer la réponse');
    expect(await screen.findByText('Bien reçu, merci.')).toBeVisible();
  });
  it('opens the signed acknowledgment of a registered letter from « Échanges » in a window (question 316, 19/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('tab', { name: /Échanges/ }));
    // Unreadable: said in the window, without anything of the answer, and the focus back on the button once closed.
    server.use(http.get('/api/documents/:id/proof', () => HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 })));
    const opener = screen.getByRole('button', { name: 'Voir l’accusé de réception' });
    await userEvent.click(opener);
    const dialog = within(await screen.findByRole('dialog', { name: /^Accusé de réception · LGR-/u }));
    expect(await dialog.findByText('Accusé de réception introuvable')).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Télécharger' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });
  it('lists the automatic sendings with their provider, and no file: they are in « Documents » alone (21/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('tab', { name: /Échanges/ }));
    await userEvent.click(screen.getByRole('tab', { name: /^Envois automatiques/ }));
    // Resend, SMS Partner and MySendingBox; neither the call nor the message written from a mailbox.
    expect(screen.getAllByText('Resend').length).toBeGreaterThan(0);
    expect(screen.getByText('SMS Partner')).toBeVisible();
    expect(screen.getAllByText('MySendingBox').length).toBeGreaterThan(0);
    expect(screen.queryByText('Appel sortant · 4 min 32')).toBeNull();
    expect(screen.queryByRole('tab', { name: /Preuves d’envoi/ })).toBeNull();
  });
  it('lists the documents of the case by category, and opens one in a window (11/12/2026, 02/01/2027)', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('tab', { name: /^Documents/ }));
    const row = await screen.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS\.pdf/ });
    // Those of another case are not there.
    expect(screen.queryByText('BL-2026-10-02 (contestation).pdf')).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Aperçu du document' })).toBeNull();
    await userEvent.click(row);
    const detail = screen.getByRole('complementary', { name: 'Aperçu du document' });
    expect(within(detail).getByRole('button', { name: 'Télécharger' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Aperçu du document' })).toBeNull());
    await userEvent.click(screen.getByRole('tab', { name: /Factures du créancier/ }));
    await waitFor(() => expect(screen.queryByText('Relance n°2 – Bâtiplus SAS.pdf')).toBeNull());
    expect(screen.getByText(wholeText('F-2026-0712.pdf'))).toBeVisible();
  });
  it('marks an address that Resend rejected, and says where each e-mail reminder stands (question 226)', async () => {
    openAs('cl', '/debiteurs/demo');
    // Beside the sections, two phones and two e-mails at most (02/01/2027): the address set aside is in the tab « Contacts ».
    const contacts = await screen.findByRole('group', { name: 'Contacts du débiteur' });
    expect(within(contacts).getAllByRole('listitem')).toHaveLength(4);
    expect(within(contacts).queryByText('Adresse invalide')).toBeNull();
    await userEvent.click(within(contacts).getByRole('button', { name: 'Voir tous les contacts (5)' }));
    expect(screen.getByRole('tab', { name: /Contacts/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Adresse invalide')).toBeVisible();
    expect(screen.getByText('Rebond Resend le 12/11')).toBeVisible();
    // Never offered to write to.
    expect(screen.queryByRole('button', { name: 'Écrire à j.ferrand@batiplus.fr' })).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: /Échanges/ }));
    expect(screen.getByText('Non distribué')).toBeVisible();
    expect(screen.getByText('Niveau 2 · adresse rejetée le 12/11')).toBeVisible();
  });
  it('asks for an e-mail on the card « Contacts » while the debtor has none (02/01/2027)', async () => {
    const detail = (await (await call('cl', '/cases/demo')).json()) as CaseDetail;
    const contacts = detail.contacts.filter((item) => item.kind !== 'EMAIL');
    server.use(http.get('/api/cases/:id', () => HttpResponse.json({ ...detail, contacts })));
    openAs('cl', '/debiteurs/demo');
    const card = await screen.findByRole('group', { name: 'Contacts du débiteur' });
    expect(within(card).getByText(/les relances par e-mail ne peuvent pas partir/u)).toBeVisible();
    await userEvent.click(within(card).getByRole('button', { name: 'Ajouter une adresse e-mail' }));
    expect(await screen.findByRole('dialog', { name: 'Ajouter un contact' })).toBeVisible();
  });
  it('keeps aside an address Hunter.io had called invalid, until a colleague uses it anyway (19/12/2026)', async () => {
    checkedEmails.set('demo/e2', '2026-12-13');
    openAs('cl', '/debiteurs/demo?onglet=contacts');
    const contacts = await screen.findByRole('table', { name: 'Contacts du débiteur' });
    expect(within(contacts).getByText('Vérification Hunter.io le 13/12')).toBeVisible();
    expect(within(contacts).getAllByText('Adresse invalide')).toHaveLength(2);
    // A bounce is not offered back from here.
    expect(within(contacts).getAllByRole('button', { name: /^Utiliser quand même/ })).toHaveLength(1);
    await userEvent.click(within(contacts).getByRole('button', { name: 'Utiliser quand même j.ferrand@batiplus.example' }));
    expect(await screen.findByText('Adresse remise en service : les envois automatiques peuvent de nouveau l’utiliser.')).toBeVisible();
    expect(await within(contacts).findByRole('button', { name: 'Écrire à j.ferrand@batiplus.example' })).toBeVisible();
    // The service is removed: nothing offers to check an address any more.
    expect(within(contacts).queryByRole('button', { name: /^Vérifier l’adresse/ })).toBeNull();
    expect(within(contacts).queryByRole('button', { name: /^Utiliser quand même/ })).toBeNull();
    // Said in the history, as the API says it.
    await userEvent.click(screen.getByRole('tab', { name: /Historique/ }));
    expect(await screen.findByText('Adresse e-mail rétablie')).toBeVisible();
  });
  it('shows the e-mails and SMS of the case with their author, and opens their conversation (10/12/2026)', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('tab', { name: /Échanges/ }));
    expect(screen.getByText('De Julien Ferrand')).toBeVisible();
    expect(screen.getByText('Par Camille Laurent')).toBeVisible();
    expect(screen.getByText('SMS reçu')).toBeVisible();
    expect(screen.getByText('Bien reçu, je vous rappelle demain matin.')).toBeVisible();
    // Its conversation, opened in E-mails: never its number in the address.
    await userEvent.click(screen.getAllByRole('button', { name: 'Ouvrir la conversation' })[0]!);
    expect((await screen.findAllByText(/Suite à notre échange téléphonique/)).length).toBeGreaterThan(0);
    expect(window.location.search).toBe('');
  });
  it('greys the box of the cases one only reads, instead of ignoring the click (20/12/2026)', async () => {
    openAs('ad', '/debiteurs');
    const boxes = await screen.findAllByRole('checkbox', { name: /^Sélectionner /u });
    expect(boxes.some((box) => (box as HTMLButtonElement).disabled)).toBe(true);
    const free = boxes.filter((box) => !(box as HTMLButtonElement).disabled);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tout sélectionner' }));
    expect(boxes.filter((box) => box.getAttribute('aria-checked') === 'true')).toEqual(free);
  });
  it('rounds the amounts of the list to the euro, without cents (20/12/2026)', async () => {
    openAs('cl', '/debiteurs');
    const row = (await screen.findByRole('link', { name: 'Bâtiplus SAS' })).closest('tr')!;
    expect(within(row).getByText(/^48\s200\s€$/u)).toBeVisible();
    expect(row).not.toHaveTextContent(/\d[.,]\d{2}\s€/u);
  });
  it('has no « Échanges » tab in Débiteurs: the exchanges stay on each case (11/12/2026)', async () => {
    openAs('cl', '/debiteurs');
    await screen.findByRole('region', { name: 'Liste des dossiers' });
    expect(screen.queryByRole('tab', { name: /Échanges/ })).toBeNull();
  });
  it('lists the exchanges to the Developer (question 410, in his own name since 19/12/2026)', async () => {
    expect((await call('dev', '/cases/exchanges?period=all', { query: '' })).status).toBe(200);
  });
  /** The card « Contacts », found by its title. */
  const contactCard = async () => within((await screen.findByRole('heading', { name: 'Contacts' })).closest('section')!);
  it('writes the address of the main contact on two lines, never all in capitals (11/12/2026)', async () => {
    changedDetails.demo = {
      siret: '51233487100088',
      address: '14 AV DES TILLEULS',
      postalCode: '69003',
      city: 'LYON 3EME',
      contactName: 'Julien Ferrand',
      contactTitle: 'gérant',
    };
    openAs('cl', '/debiteurs/demo');
    const card = await contactCard();
    expect(card.getByText('14 Av des Tilleuls')).toBeVisible();
    expect(card.getByText('69003 Lyon 3eme')).toBeVisible();
  });
  it('says nothing of a main contact nobody named (11/12/2026)', async () => {
    changedDetails.demo = { siret: '51233487100088', address: '12 rue des Artisans', postalCode: '69007', city: 'Lyon', contactName: '', contactTitle: '' };
    openAs('cl', '/debiteurs/demo');
    await contactCard();
    expect(screen.queryByText(/Aucun interlocuteur/iu)).toBeNull();
    expect(screen.getByText('Contact principal non renseigné')).toBeVisible();
  });
  it('records a GDPR request', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer une demande RGPD' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.type(within(dialog).getByLabelText(/reçue/), 'Par courrier');
    await confirmWith('Enregistrer la demande');
    expect(await screen.findByText(/registre des données personnelles/)).toBeVisible();
  });
  it('lets the Developer record a GDPR request on a case he acts on, in his own name (19/12/2026)', async () => {
    const first = openAs('dev', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer une demande RGPD' }));
    expect(screen.queryByText('Pour le compte du Directeur')).toBeNull();
    await userEvent.type(within(await screen.findByRole('alertdialog')).getByLabelText(/reçue/), 'Par téléphone');
    await confirmWith('Enregistrer la demande');
    expect(await screen.findByText(/registre des données personnelles/)).toBeVisible();
    first.unmount();
    // On a case of a Director too (19/12/2026, « sans limite »).
    openAs('dev', '/debiteurs/lagarde');
    expect(await screen.findByRole('button', { name: 'Enregistrer une demande RGPD' })).toBeVisible();
    expect(screen.queryByText('Lecture seule')).toBeNull();
    // Every delegation withdrawn, he still records it on the others.
    state.delegations = [];
    try {
      expect((await call('dev', '/gdpr/requests', { caseId: 'demo', kind: 'ACCESS', origin: 'Courrier' })).status).toBe(204);
    } finally {
      state.delegations = [...ALL_DELEGATIONS];
    }
  });
});

describe('the refusals of a reminder, as the API', () => {
  afterEach(resetSettings);
  const email = (recipient: string) => ({ channel: 'EMAIL', template: 'FRIENDLY', recipient });
  const letter = (template: string) => ({ channel: 'REGISTERED_LETTER', template, recipient: '12 rue des Artisans, 69007 Lyon' });
  const answer = async (response: Response) => [response.status, response.status === 204 ? null : ((await response.json()) as unknown)];
  /** What a grouped reminder would send to each case, or why nothing. */
  const preview = async (account: string, ...ids: string[]) =>
    ((await (await call(account, '/cases/reminders/preview', { ids })).json()) as { items: { template: string | null; reason: string | null }[] }).items.map(
      (item) => item.reason ?? item.template,
    );
  /** As the Director in Paramètres › Relances, on the version shown. */
  const setRelances = async (values: Record<string, string>) => {
    const { version } = (await (await call('ad', '/settings/firm/relances')).json()) as { version: number };
    expect((await call('ad', `/settings/firm/relances?version=${version}`, values, 'PUT')).status).toBe(204);
  };
  /** A case opened here by the manager, at Médiatel, for Bâtiplus SAS, already a debtor of Matériaux Delta (`demo`). */
  const openCase = async (emails: string[]) => {
    const opened = await call('cl', '/cases', {
      creditorId: 'mt',
      mandateId: 'mt-m1',
      externalReference: '',
      kind: 'COMPANY',
      number: '51233487100088',
      name: 'Bâtiplus SAS',
      nameConfirmed: true,
      legalForm: '',
      address: '12 rue des Artisans',
      postalCode: '69007',
      city: 'Lyon',
      contactName: '',
      contactTitle: '',
      contacts: emails.map((value) => ({ kind: 'EMAIL', label: 'Comptabilité', value, primary: true })),
      invoices: [{ number: 'F-1', externalRef: '', issuedOn: '2026-08-28', dueOn: '2026-09-27', amount: 48_600, left: 48_600 }],
      scenario: 'BUSINESS',
      toMe: true,
      expected: { principal: 48_600, invoices: 1 },
    });
    expect(opened.status).toBe(200);
    return ((await opened.json()) as { id: string }).id;
  };

  it('of a single one: the case, the address, the right to override, then the service and the hours', async () => {
    expect(await answer(await call('hb', '/cases/castel/reminders', email('contact@castel.example')))).toEqual([409, { code: 'CASE_CLOSED' }]);
    expect(await answer(await call('hb', '/cases/castel/reminders', letter('FRIENDLY')))).toEqual([409, { code: 'CASE_CLOSED' }]);
    expect(await answer(await call('cl', '/cases/meunier/reminders', email('contact@meunier.example')))).toEqual([409, { code: 'INDIVIDUAL' }]);
    // Only to an address of the case, whatever its capitals and spaces.
    expect(await answer(await call('cl', '/cases/demo/reminders', email('compta@exemple.test')))).toEqual([409, { code: 'UNKNOWN_RECIPIENT' }]);
    expect(await answer(await call('cl', '/cases/demo/reminders', email(' Compta@Batiplus.example ')))).toEqual([204, null]);
    // An officer may not override the cap: said after the address, before what stops every reminder.
    const override = { ...email('contact@helio.example'), capOverride: 'Demande expresse du débiteur' };
    expect(await answer(await call('hb', '/cases/helio/reminders', { ...override, recipient: 'inconnu@helio.example' }))).toEqual([
      409,
      { code: 'UNKNOWN_RECIPIENT' },
    ]);
    expect((await call('ad', '/secrets/k-resend/revoke', {})).status).toBe(204);
    expect((await call('hb', '/cases/helio/reminders', override)).status).toBe(403);
    expect(await answer(await call('hb', '/cases/helio/reminders', email('contact@helio.example')))).toEqual([409, { code: 'SERVICE_NOT_READY' }]);
    resetSettings();
    // Wednesday 25/11/2026 at 10:30, when every simulated e-mail leaves: no e-mail on Wednesdays any more. A letter has no hours.
    await setRelances({ 'send-wed': '' });
    expect(await answer(await call('hb', '/cases/helio/reminders', email('contact@helio.example')))).toEqual([409, { code: 'OUTSIDE_HOURS' }]);
    expect(await answer(await call('hb', '/cases/helio/reminders', letter('FRIENDLY')))).toEqual([204, null]);
  });
  it('of a grouped one: the case first, then the hours', async () => {
    await setRelances({ 'send-wed': '' });
    expect(await preview('hb', 'castel', 'mistral', 'helio')).toEqual(['CASE_CLOSED', 'CASE_DISPUTED', 'OUTSIDE_HOURS']);
    expect(await (await call('hb', '/cases/reminders', { items: [{ id: 'helio', template: 'FRIENDLY' }] })).json()).toEqual({
      queued: 0,
      skipped: [{ id: 'helio', reason: 'OUTSIDE_HOURS' }],
    });
  });
  it('before the first letter of a case, which its first registered letter gives it', async () => {
    const id = await openCase(['compta@batiplus.example']);
    expect(await answer(await call('cl', `/cases/${id}/reminders`, email('compta@batiplus.example')))).toEqual([409, { code: 'NO_FIRST_LETTER' }]);
    expect(await preview('cl', id, 'demo')).toEqual(['NO_FIRST_LETTER', 'FRIENDLY']);
    // A letter that quotes the first one is refused before the service is asked.
    expect((await call('ad', '/secrets/k-msb/revoke', {})).status).toBe(204);
    expect(await answer(await call('cl', `/cases/${id}/reminders`, letter('FIRM')))).toEqual([409, { code: 'NO_FIRST_LETTER' }]);
    expect(await answer(await call('cl', `/cases/${id}/reminders`, letter('FRIENDLY')))).toEqual([409, { code: 'SERVICE_NOT_READY' }]);
    resetSettings();
    expect(await answer(await call('cl', `/cases/${id}/reminders`, letter('FRIENDLY')))).toEqual([204, null]);
    expect(((await (await call('cl', `/cases/${id}`)).json()) as { firstLetter: unknown }).firstLetter).toEqual({
      reference: 'LR-2026-0301',
      date: '2026-11-25',
    });
    expect(await preview('cl', id)).toEqual(['FRIENDLY']);
    expect(await answer(await call('cl', `/cases/${id}/reminders`, email('compta@batiplus.example')))).toEqual([204, null]);
  });
  it('to a case without an e-mail address, once its first letter has left', async () => {
    const id = await openCase([]);
    expect(await answer(await call('cl', `/cases/${id}/reminders`, letter('FRIENDLY')))).toEqual([204, null]);
    expect(await answer(await call('cl', `/cases/${id}/reminders`, email('compta@batiplus.example')))).toEqual([409, { code: 'NO_EMAIL' }]);
    expect(await preview('cl', id)).toEqual(['NO_EMAIL']);
  });
  it('beyond the cap of the debtor, all creditors together, held across a grouped reminder', async () => {
    const id = await openCase(['compta@batiplus.example']);
    expect(await answer(await call('cl', `/cases/${id}/reminders`, letter('FRIENDLY')))).toEqual([204, null]);
    // One e-mail a week: Bâtiplus SAS receives the reminder of Matériaux Delta, not that of Médiatel too. Not in the preview.
    await setRelances({ emails: '1' });
    expect(await preview('cl', id, 'demo')).toEqual(['FRIENDLY', 'FRIENDLY']);
    const items = [id, 'demo'].map((item) => ({ id: item, template: 'FRIENDLY' }));
    expect(await (await call('cl', '/cases/reminders', { items })).json()).toEqual({ queued: 1, skipped: [{ id, reason: 'CONTACT_CAP' }] });
    expect(await answer(await call('cl', `/cases/${id}/reminders`, email('compta@batiplus.example')))).toEqual([409, { code: 'CONTACT_CAP' }]);
  });
  it('under a plan its debtor accepted and respects, not in default, and after a formal notice by letter', async () => {
    // Cabinet Orsay pays its plan on time: the reminders wait.
    expect(await answer(await call('cl', '/cases/orsay/reminders', letter('FRIENDLY')))).toEqual([409, { code: 'PLAN_RESPECTED' }]);
    expect(await preview('cl', 'orsay')).toEqual(['PLAN_RESPECTED']);
    // Nordis Logistique has missed an installment: « En défaut », the plan suspends nothing any more (question 303).
    expect(await answer(await call('cl', '/cases/nordis/reminders', email('contact@nordis.example')))).not.toEqual([409, { code: 'PLAN_RESPECTED' }]);
    expect(await preview('cl', 'nordis')).not.toEqual(['PLAN_RESPECTED']);
    // Nothing in a grouped reminder once a formal notice is in the story of the case, whatever its channel (question 220).
    expect(await answer(await call('cl', '/cases/durand/reminders', letter('FORMAL_NOTICE')))).toEqual([204, null]);
    expect(await preview('cl', 'durand')).toEqual(['NO_NEXT_REMINDER']);
  });
  it('until the day of a promise of payment, included: the last one noted holds, and « Annuler » of its sheet takes it back (question 218)', async () => {
    // The simulations live on Wednesday 25/11/2026: a promise for that very day still holds.
    expect((await call('cl', '/calls/demo/qualification', promiseSheet('2026-11-25'))).status).toBe(204);
    expect(await answer(await call('cl', '/cases/demo/reminders', email('compta@batiplus.example')))).toEqual([409, { code: 'PROMISE_PENDING' }]);
    expect(await answer(await call('cl', '/cases/demo/reminders', letter('FIRM')))).toEqual([409, { code: 'PROMISE_PENDING' }]);
    expect(await preview('cl', 'demo')).toEqual(['PROMISE_PENDING']);
    expect(await (await call('cl', '/cases/reminders', { items: [{ id: 'demo', template: 'FRIENDLY' }] })).json()).toEqual({
      queued: 0,
      skipped: [{ id: 'demo', reason: 'PROMISE_PENDING' }],
    });
    // A later sheet promises for the day before: it replaces the first promise, and holds nothing.
    expect((await call('cl', '/calls/demo/qualification', promiseSheet('2026-11-24'))).status).toBe(204);
    expect(await preview('cl', 'demo')).not.toEqual(['PROMISE_PENDING']);
    // « Annuler » of that sheet: the promise noted before holds again.
    expect((await call('cl', '/calls/demo/qualification', undefined, 'DELETE')).status).toBe(204);
    expect(await preview('cl', 'demo')).toEqual(['PROMISE_PENDING']);
  });
});

it('opens the creditor file, its debtors listed as in Débiteurs, their invoices in a bubble (21/12/2026)', async () => {
  openAs('cl', '/creanciers');
  await userEvent.click(await screen.findByRole('link', { name: 'Matériaux Delta' }));
  const table = await screen.findByRole('table', { name: 'Débiteurs et factures' });
  const names = () =>
    within(table)
      .getAllByRole('link')
      .map((link) => link.textContent);
  expect(names()[0]).toBe('Bâtiplus SAS');
  // Sorted by what is owed, the largest first: a click on the column turns the order round, a second one back.
  const before = names();
  const amount = within(table).getByRole('button', { name: /Montant dû/u });
  await userEvent.click(amount);
  if (names()[0] === before[0]) await userEvent.click(amount);
  expect(names()).toEqual([...before].reverse());
  expect(screen.queryByText('F-2026-0712')).toBeNull();
  await userEvent.click(within(table).getByRole('button', { name: '3 factures de Bâtiplus SAS' }));
  expect(await screen.findByText('F-2026-0712')).toBeVisible();
  // The reference of the creditor, then the state of each invoice, as on the page of the debtor.
  expect(screen.getByText('MD-71204')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Ouvrir les factures du dossier' })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByRole('tab', { name: 'Reversements' }));
  expect(screen.getByText('12 encaissements')).toBeVisible();
});

it('writes to the debtor from the case file, only with the right to act on it', async () => {
  openAs('cl', '/debiteurs/demo');
  await userEvent.click(await screen.findByRole('tab', { name: /Échanges/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Écrire un e-mail' }));
  await userEvent.type(await screen.findByLabelText(/^Objet/), 'Votre dossier');
  await userEvent.type(screen.getByLabelText(/^Message/), 'Bonjour');
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  const dialog = within(await screen.findByRole('alertdialog'));
  expect(dialog.getByText(/Camille LAURENT <cl@legarec.fr>/)).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Envoyer' }));
  expect(await screen.findByText('Message envoyé.')).toBeVisible();
  const body = { to: 'x@exemple.fr', subject: 'a', paragraphs: ['b'], caseId: 'demo' };
  expect((await call('ad', '/emails/messages', body)).status).toBe(403);
  // The Developer acts on the case, in his own name: only the address is refused.
  expect((await call('dev', '/emails/messages', body)).status).toBe(422);
});
it('asks the creditor in its space from the case file, after a confirmation with its summary; its cancellation is confirmed', async () => {
  openAs('cl', '/debiteurs/demo');
  await userEvent.click(await screen.findByRole('button', { name: 'Demander au créancier' }));
  expect(screen.getByLabelText('Destinataire')).toHaveValue('Espace créancier · 1 compte actif');
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }));
  expect(screen.getByText('Écrivez votre demande.')).toBeVisible();
  await userEvent.type(screen.getByLabelText(/^Message/), 'Pouvez-vous nous transmettre le bon de livraison ?');
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }));
  const dialog = within(await screen.findByRole('alertdialog'));
  expect(dialog.getByText('1 compte actif, averti par e-mail')).toBeVisible();
  expect(dialog.getByText('Pièce manquante')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la demande' }));
  expect(await screen.findByText('Demande envoyée dans l’espace du créancier.')).toBeVisible();
  const card = within((await screen.findByRole('heading', { name: 'Demandes au créancier' })).closest('section')!);
  expect(card.getByText('Pouvez-vous nous transmettre le bon de livraison ?')).toBeVisible();
  expect(card.getByText('En attente de réponse')).toBeVisible();
  // Confirmed first, with its summary (question 353): « Garder la demande » keeps it.
  await userEvent.click(card.getByRole('button', { name: /^Annuler la demande : Pièce manquante du / }));
  const asked = within(await screen.findByRole('alertdialog'));
  expect(asked.getByText('Pouvez-vous nous transmettre le bon de livraison ?')).toBeVisible();
  await userEvent.click(asked.getByRole('button', { name: 'Garder la demande' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(card.getByText('En attente de réponse')).toBeVisible();
  await userEvent.click(card.getByRole('button', { name: /^Annuler la demande : Pièce manquante du / }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Annuler la demande' }));
  expect(await screen.findByText('Demande annulée : le créancier ne la voit plus.')).toBeVisible();
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Demandes au créancier' })).toBeNull());
  expect(screen.queryByRole('button', { name: 'Annuler' })).toBeNull();
  const body = { topic: 'OTHER', text: 'Bonjour', accounts: 1 };
  expect((await call('ad', '/cases/demo/creditor-requests', body)).status).toBe(403);
  expect((await call('cl', '/cases/demo/creditor-requests', { ...body, accounts: 2 })).status).toBe(409);
});
it('proposes a text for the request to the creditor, applied and undone by a click, never sent by itself (22/12/2026)', async () => {
  openAs('cl', '/debiteurs/demo');
  await userEvent.click(await screen.findByRole('button', { name: 'Demander au créancier' }));
  const message = screen.getByLabelText(/^Message/);
  await userEvent.type(message, 'bon de livraison svp');
  await userEvent.click(screen.getByRole('button', { name: 'Rédiger avec l’IA' }));
  const draft = within(await screen.findByRole('region', { name: 'Brouillon de la demande' }));
  expect(message).toHaveValue('bon de livraison svp');
  await userEvent.click(draft.getByRole('button', { name: 'Appliquer' }));
  expect((message as HTMLTextAreaElement).value).toMatch(/bon de livraison signé/);
  await userEvent.click(draft.getByRole('button', { name: 'Annuler' }));
  expect(message).toHaveValue('bon de livraison svp');
  await userEvent.click(draft.getByRole('button', { name: 'Ignorer' }));
  expect(draft.getByText('Brouillon ignoré.')).toBeVisible();
  // Another request says nothing of what is needed: it has to be noted first.
  await userEvent.selectOptions(screen.getByLabelText('Demande'), 'OTHER');
  await userEvent.clear(message);
  await userEvent.click(screen.getByRole('button', { name: 'Proposer un autre texte' }));
  expect(await screen.findByText(/Notez en quelques mots ce que vous demandez/)).toBeVisible();
});
it('says why the help is off when the firm did not switch it on', async () => {
  onTestFinished(() => void (assistant.creditorRequests = true));
  assistant.creditorRequests = false;
  openAs('cl', '/debiteurs/demo');
  await userEvent.click(await screen.findByRole('button', { name: 'Demander au créancier' }));
  expect(screen.getByRole('button', { name: 'Rédiger avec l’IA' })).toBeDisabled();
  expect(screen.getByText(/s’active dans Paramètres › Assistant IA/)).toBeVisible();
});
it('asks the main contact by e-mail when the space of the creditor has no active account (question 351)', async () => {
  onTestFinished(() => void vi.restoreAllMocks());
  vi.spyOn(creditorFacts, 'accountsOf').mockReturnValue(0);
  const contactOf = vi.spyOn(creditorFacts, 'contactOf').mockReturnValue({ id: 'contact-1', name: 'Claire Besson', email: 'c.besson@exemple.fr' });
  openAs('cl', '/debiteurs/demo');
  await userEvent.click(await screen.findByRole('button', { name: 'Demander au créancier' }));
  expect(screen.getByLabelText('Destinataire')).toHaveValue('Claire Besson (c.besson@exemple.fr), contact principal, par e-mail');
  await userEvent.type(screen.getByLabelText(/^Message/), 'Pouvez-vous nous transmettre le bon de livraison ?');
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }));
  const dialog = within(await screen.findByRole('alertdialog'));
  expect(dialog.getByText('Claire Besson (c.besson@exemple.fr), contact principal')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la demande' }));
  expect(await screen.findByText('Demande envoyée par e-mail au contact principal du créancier.')).toBeVisible();
  const card = within((await screen.findByRole('heading', { name: 'Demandes au créancier' })).closest('section')!);
  expect(card.getByText(/par e-mail au contact principal/)).toBeVisible();
  // Another contact than the confirmation named; then no contact at all: nothing can leave.
  const body = { topic: 'OTHER', text: 'Bonjour', accounts: 0, contact: 'contact-2' };
  expect(await (await call('cl', '/cases/demo/creditor-requests', body)).json()).toEqual({ code: 'CHANGED' });
  contactOf.mockReturnValue(null);
  expect(await (await call('cl', '/cases/demo/creditor-requests', body)).json()).toEqual({ code: 'NO_CREDITOR_CONTACT' });
});
it('lifts a dispute from the case file, with a reason of the list, after a confirmation (question 305)', async () => {
  openAs('cl', '/debiteurs/mistral');
  expect(await screen.findByText('Créance contestée')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Lever la contestation' }));
  await userEvent.selectOptions(screen.getByLabelText('Motif'), 'Accord trouvé avec le débiteur');
  await userEvent.click(screen.getByRole('button', { name: 'Lever la contestation' }));
  const dialog = within(await screen.findByRole('alertdialog'));
  expect(dialog.getByText('Accord trouvé avec le débiteur')).toBeVisible();
  expect(dialog.getByText('En relance')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Lever la contestation' }));
  expect(await screen.findByText('Contestation levée : le dossier est de nouveau en relance.')).toBeVisible();
  await waitFor(() => expect(screen.queryByText('Créance contestée')).not.toBeInTheDocument());
  // No longer in dispute: lifted again, it is refused; the Director does not act on it.
  expect((await call('cl', '/cases/mistral/dispute/lift', { reason: 'Contestation non fondée' })).status).toBe(409);
  expect((await call('ad', '/cases/mistral/dispute/lift', { reason: 'Contestation non fondée' })).status).toBe(403);
});
it('sends a payment link from the case file by e-mail or SMS, after a confirmation with its summary', async () => {
  openAs('cl', '/debiteurs/demo');
  await userEvent.click(await screen.findByRole('button', { name: 'Envoyer un lien de paiement' }));
  await userEvent.selectOptions(screen.getByLabelText('Canal'), 'SMS');
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
  const dialog = within(await screen.findByRole('alertdialog'));
  expect(dialog.getByText('SMS')).toBeVisible();
  expect(dialog.getByText(/sans le code de paiement/)).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Envoyer le lien' }));
  expect(await screen.findByText('Lien de paiement envoyé.')).toBeVisible();
  expect((await call('ad', '/cases/demo/payment-links', { channel: 'EMAIL', recipient: 'compta@batiplus.example' })).status).toBe(403);
});

describe('company of the debtor (Sirene register, 06/12/2026)', () => {
  const company = (overrides: Record<string, unknown> = {}) => ({
    siren: '512334871',
    nom_raison_sociale: 'BATIPLUS RENOVATION',
    nom_complet: 'BATIPLUS RENOVATION',
    nature_juridique: '5710',
    etat_administratif: 'A',
    activite_principale: '43.39Z',
    date_creation: '2009-03-02',
    tranche_effectif_salarie: '11',
    dirigeants: [{ nom: 'FERRAND', prenoms: 'JULIEN MARC', qualite: 'Président', type_dirigeant: 'personne physique' }],
    siege: { siret: '51233487100012', numero_voie: '3', type_voie: 'RUE', libelle_voie: 'DES LILAS', code_postal: '75011', libelle_commune: 'PARIS' },
    matching_etablissements: [
      {
        siret: '51233487100088',
        etat_administratif: 'A',
        numero_voie: '12',
        type_voie: 'RUE',
        libelle_voie: 'DES ARTISANS',
        code_postal: '69007',
        libelle_commune: 'LYON',
      },
    ],
    ...overrides,
  });
  const register = (answer: Record<string, unknown>, asked: string[] = []) =>
    server.use(
      http.get(PUBLIC_DATA.companies, ({ request }) => {
        asked.push(new URL(request.url).searchParams.get('q') ?? '');
        return HttpResponse.json({ results: [answer] });
      }),
    );

  it('reads the company of the SIRET when the case opens, and says what differs without changing anything', async () => {
    const asked: string[] = [];
    register(company(), asked);
    openAs('cl', '/debiteurs/demo');
    const card = (await screen.findByRole('heading', { name: 'Identité de l’entreprise' })).closest('section') ?? document.body;
    expect(await within(card as HTMLElement).findByText('10 à 19 salariés')).toBeVisible();
    expect(within(card as HTMLElement).getByText('Active')).toBeVisible();
    expect(within(card as HTMLElement).getByText('02/03/2009')).toBeVisible();
    // No « Direction » since 20/12/2026: the managers are not shown.
    expect(within(card as HTMLElement).queryByText('Direction')).toBeNull();
    expect(within(card as HTMLElement).getByText(/Nom au répertoire : Batiplus Renovation/)).toBeVisible();
    // Neither the SIRET of the header nor the VAT number of the card is a call link of 3CX; the phone numbers stay links.
    expect(linkedIdentifiers(document.body)).toEqual([]);
    expect(document.querySelector('a[href^="tel:"]')).not.toBeNull();
    // Only the SIRET left for the register.
    expect(asked).toEqual(['51233487100088']);
    await userEvent.click(within(card as HTMLElement).getByRole('button', { name: 'Modifier le débiteur' }));
    expect(await screen.findByLabelText(/Nom du débiteur/)).toBeVisible();
  });
  it('writes an address once: the head office at the address of « Contact principal » leaves the card (14/12/2026)', async () => {
    register(
      company({
        siege: { siret: '51233487100088', numero_voie: '12', type_voie: 'RUE', libelle_voie: 'DES ARTISANS', code_postal: '69007', libelle_commune: 'LYON' },
      }),
    );
    openAs('cl', '/debiteurs/demo');
    const card = (await screen.findByRole('heading', { name: 'Identité de l’entreprise' })).closest('section') ?? document.body;
    expect(await within(card as HTMLElement).findByText('10 à 19 salariés')).toBeVisible();
    expect(within(card as HTMLElement).queryByText('Siège')).toBeNull();
    expect(within(card as HTMLElement).queryByText(/Artisans/iu)).toBeNull();
  });
  it('keeps a head office elsewhere, and drops an establishment at the address of the contact', async () => {
    register(company());
    openAs('cl', '/debiteurs/demo');
    const card = (await screen.findByRole('heading', { name: 'Identité de l’entreprise' })).closest('section') ?? document.body;
    expect(await within(card as HTMLElement).findByText(/des Lilas/iu)).toBeVisible();
    expect(within(card as HTMLElement).queryByText('Établissement')).toBeNull();
  });
  it('warns of a ceased company and of a closed establishment', async () => {
    register(company({ etat_administratif: 'C', date_fermeture: '2025-06-30' }));
    openAs('cl', '/debiteurs/demo');
    expect(await screen.findByText('Entreprise cessée')).toBeVisible();
    expect(screen.getByText(/cessée depuis le 30\/06\/2025/)).toBeVisible();
  });
  it('says when the establishment of the SIRET is closed while the company is active', async () => {
    register(
      company({
        matching_etablissements: [
          { siret: '51233487100088', etat_administratif: 'F', date_fermeture: '2024-01-31', code_postal: '69007', libelle_commune: 'LYON' },
        ],
      }),
    );
    openAs('cl', '/debiteurs/demo');
    expect(await screen.findByText('Établissement fermé')).toBeVisible();
    expect(linkedIdentifiers(document.body)).toEqual([]);
  });
  it('asks the register for a sole trader on a click only', async () => {
    const detail = (await (await call('cl', '/cases/demo')).json()) as { register: { siret: string } };
    server.use(http.get('/api/cases/demo', () => HttpResponse.json({ ...detail, register: { kind: 'SOLE_TRADER', siret: detail.register.siret } })));
    const asked: string[] = [];
    register(company({ nature_juridique: '1000' }), asked);
    openAs('cl', '/debiteurs/demo');
    const ask = await screen.findByRole('button', { name: 'Chercher dans le répertoire Sirene' });
    expect(asked).toEqual([]);
    await userEvent.click(ask);
    expect(await screen.findByText('10 à 19 salariés')).toBeVisible();
    expect(asked).toEqual(['51233487100088']);
  });
  it('shows what the last monthly reading kept when the register does not answer, with its day (19/12/2026)', async () => {
    server.use(http.get(PUBLIC_DATA.companies, () => HttpResponse.error()));
    openAs('cl', '/debiteurs/nordis');
    const card = (await screen.findByRole('heading', { name: 'Identité de l’entreprise' })).closest('section') ?? document.body;
    expect(
      await within(card as HTMLElement).findByText(
        (_, node) => node?.tagName === 'P' && /^Source : Insee et INPI · lu le \d{2}\/\d{2}\/\d{4}$/u.test(node.textContent ?? ''),
      ),
    ).toBeVisible();
    expect(within(card as HTMLElement).getByText(/cessée depuis le 30\/09\/2026/)).toBeVisible();
    expect(within(card as HTMLElement).getByText('6 à 9 salariés')).toBeVisible();
    expect(within(card as HTMLElement).getByText('Petite ou moyenne entreprise (PME)')).toBeVisible();
    expect(within(card as HTMLElement).getByText(/lu le 20\/11\/2026/)).toBeVisible();
    expect(linkedIdentifiers(document.body)).toEqual([]);
  });
  it('marks a ceased company in the list of the debtors', async () => {
    openAs('cl', '/debiteurs');
    const row = (await screen.findByRole('link', { name: /Nordis Logistique/ })).closest('tr') ?? document.body;
    // Beside the status, not under the name: one badge there made every row of the list higher (26/12/2026).
    expect(
      within(row as HTMLElement)
        .getByText('Entreprise cessée')
        .closest('td'),
    ).toHaveAttribute('data-label', 'Statut');
    expect(screen.getAllByText('Entreprise cessée')).toHaveLength(1);
  });
  it('shows the company of a creditor, without its managers', async () => {
    openAs('cl', '/creanciers/md?onglet=convention');
    const card = (await screen.findByRole('heading', { name: 'Identité de l’entreprise' })).closest('section') ?? document.body;
    expect(within(card as HTMLElement).getByText('20 à 49 salariés')).toBeVisible();
    expect(within(card as HTMLElement).getByText(/18 Rue des Forges, 69007 Lyon/)).toBeVisible();
    expect(within(card as HTMLElement).queryByText('Direction')).toBeNull();
  });
  it('shows no card for an individual', async () => {
    const detail = (await (await call('cl', '/cases/demo')).json()) as Record<string, unknown>;
    server.use(http.get('/api/cases/demo', () => HttpResponse.json({ ...detail, register: null })));
    openAs('cl', '/debiteurs/demo');
    expect(await screen.findByRole('heading', { name: 'Contacts' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Identité de l’entreprise' })).toBeNull();
  });

  describe('address to check after a letter came back (lot 7)', () => {
    const sending = '0193a7f2-6c1e-7b3d-9f40-2b8e5d1c7a90';
    const returned = 'Courrier retourné le 05/12/2026 (adresse erronée) : adresse à vérifier';
    it('is said above the card, and confirmed by whoever acts on the case', async () => {
      register(company());
      addressChecks.set('demo', { since: '2026-12-05', reason: 'WRONG_ADDRESS', sending });
      openAs('cl', '/debiteurs/demo');
      expect(await screen.findByText(returned)).toBeVisible();
      expect(screen.getByText(/Aucun courrier ne part tant que l’adresse n’est pas confirmée ou corrigée/)).toBeVisible();
      await userEvent.click(screen.getByRole('button', { name: 'Confirmer l’adresse' }));
      const dialog = within(await screen.findByRole('alertdialog'));
      expect(dialog.getByText('12 rue des Artisans, 69007 Lyon')).toBeVisible();
      expect(dialog.getByText('05/12/2026 (adresse erronée)')).toBeVisible();
      await confirmWith('Confirmer l’adresse');
      expect(await screen.findByText('Adresse confirmée : les courriers peuvent repartir.')).toBeVisible();
      await waitFor(() => expect(screen.queryByText(returned)).toBeNull());
      expect(await screen.findByText('Adresse confirmée')).toBeVisible();
    });
    it('holds every letter meanwhile, and shows no button on a case read only', async () => {
      register(company());
      addressChecks.set('demo', { since: '2026-12-05', reason: 'RETURNED', sending });
      const letter = { channel: 'REGISTERED_LETTER', template: 'FRIENDLY', recipient: '12 rue des Artisans, 69007 Lyon' };
      const refused = await call('cl', '/cases/demo/reminders', letter);
      expect([refused.status, await refused.json()]).toEqual([409, { code: 'ADDRESS_TO_CHECK' }]);
      // Another letter shown than the one to check: nothing is confirmed.
      expect((await call('cl', '/cases/demo/address/confirm', { sending: '0193a7f2-6c1e-7b3d-9f40-2b8e5d1c7a91' })).status).toBe(409);
      openAs('ad', '/debiteurs/demo');
      expect(await screen.findByText('Courrier retourné le 05/12/2026 (sans avis de passage) : adresse à vérifier')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Confirmer l’adresse' })).toBeNull();
      expect((await call('ad', '/cases/demo/address/confirm', { sending })).status).toBe(403);
    });
  });

  describe('the confirmation of a registered letter compares the address of the case with the register (lot 8)', () => {
    /** Opens the confirmation of a registered letter from the case, and gives what its summary says of the register. */
    const confirmation = async () => {
      if (!screen.queryByLabelText('Canal')) await userEvent.click(await screen.findByRole('button', { name: 'Envoyer une relance' }));
      await userEvent.selectOptions(await screen.findByLabelText('Canal'), 'REGISTERED_LETTER');
      await userEvent.click(screen.getByRole('button', { name: 'Envoyer la relance' }));
      const dialog = await screen.findByRole('alertdialog', { name: 'Envoyer cette relance ?' });
      return within(dialog).queryByText('Répertoire Sirene')?.parentElement?.textContent ?? null;
    };
    const place = (fields: Record<string, unknown>) => ({ matching_etablissements: [{ siret: '51233487100088', etat_administratif: 'A', ...fields }] });

    it('says the address is the one of the register, and the letter leaves', async () => {
      register(company());
      openAs('cl', '/debiteurs/demo');
      expect(await confirmation()).toBe('Répertoire SireneAdresse identique au répertoire');
      await confirmWith('Envoyer la relance');
      expect(await screen.findByText('Relance envoyée.')).toBeVisible();
    });
    it('shows the address of the register when it differs, without stopping the letter', async () => {
      register(company(place({ numero_voie: '3', type_voie: 'RUE', libelle_voie: 'DES LILAS', code_postal: '75011', libelle_commune: 'PARIS' })));
      openAs('cl', '/debiteurs/demo');
      expect(await confirmation()).toBe('Répertoire SireneAdresse différente du répertoire : 3 Rue des Lilas, 75011 Paris');
      await confirmWith('Envoyer la relance');
      expect(await screen.findByText('Relance envoyée.')).toBeVisible();
    });
    it('says a closed establishment or a ceased company', async () => {
      register(company(place({ etat_administratif: 'F', date_fermeture: '2024-01-31', code_postal: '69007', libelle_commune: 'LYON' })));
      openAs('cl', '/debiteurs/demo');
      expect(await confirmation()).toBe('Répertoire SireneÉtablissement fermé au répertoire depuis le 31/01/2024');
    });
    it('says the register out of reach, and the letter may leave all the same', async () => {
      server.use(http.get(PUBLIC_DATA.companies, () => HttpResponse.error()));
      openAs('cl', '/debiteurs/demo');
      expect(await confirmation()).toBe('Répertoire SireneRépertoire injoignable ou SIRET inconnu : adresse non comparée');
      await confirmWith('Envoyer la relance');
      expect(await screen.findByText('Relance envoyée.')).toBeVisible();
    });
    it('has no line for an individual, and one for a sole trader too, read at the registered letter (question 342)', async () => {
      const detail = (await (await call('cl', '/cases/demo')).json()) as { register: { siret: string } };
      server.use(http.get('/api/cases/demo', () => HttpResponse.json({ ...detail, path: 'demo', register: null })));
      const asked: string[] = [];
      register(company(), asked);
      const individual = openAs('cl', '/debiteurs/demo');
      expect(await confirmation()).toBeNull();
      individual.unmount();
      // A sole trader: the card asks on a click only (28/11/2026), but every registered letter reads the register.
      server.use(
        http.get('/api/cases/demo', () => HttpResponse.json({ ...detail, path: 'demo', register: { kind: 'SOLE_TRADER', siret: detail.register.siret } })),
      );
      openAs('cl', '/debiteurs/demo');
      expect(await screen.findByRole('button', { name: 'Chercher dans le répertoire Sirene' })).toBeVisible();
      expect(asked).toEqual([]);
      expect(await confirmation()).toBe('Répertoire SireneAdresse identique au répertoire');
      expect(asked).toEqual(['51233487100088']);
    });
  });
});

describe('the card « Scénario de relance » (13/12/2026)', () => {
  const card = async () => within((await screen.findByRole('heading', { name: 'Scénario de relance' })).closest('section')!);
  it('lists the steps of the case, and says that nothing leaves before the first letter', async () => {
    const detail = (await (await call('cl', '/cases/demo')).json()) as Record<string, unknown>;
    server.use(http.get('/api/cases/demo', () => HttpResponse.json({ ...detail, firstLetter: null }), { once: true }));
    openAs('cl', '/debiteurs/demo');
    const scenario = await card();
    expect(await scenario.findByText('Rappel amiable (e-mail)')).toBeVisible();
    expect(scenario.getByText('Aucune relance ne part avant le premier courrier du dossier, toujours une lettre recommandée.')).toBeVisible();
    expect(scenario.queryByText(/^Premier courrier :/)).toBeNull();
  });
  it('says so when the case has no step', async () => {
    const detail = (await (await call('cl', '/cases/demo')).json()) as Record<string, unknown>;
    server.use(http.get('/api/cases/demo', () => HttpResponse.json({ ...detail, scenario: [] }), { once: true }));
    openAs('cl', '/debiteurs/demo');
    expect(await (await card()).findByText('Aucune étape de relance pour ce dossier.')).toBeVisible();
  });
});

describe('the numbers of invoices (14/12/2026)', () => {
  it('keeps them from the click-to-call extension of the firm, digits alone included, read as they are written', async () => {
    const detail = (await (await call('cl', '/cases/demo')).json()) as { invoices: { number: string }[] };
    const invoices = detail.invoices.map((invoice, index) => (index === 1 ? { ...invoice, number: '20261184' } : invoice));
    server.use(http.get('/api/cases/demo', () => HttpResponse.json({ ...detail, invoices }), { once: true }));
    openAs('cl', '/debiteurs/demo');
    const element = await screen.findByRole('table', { name: 'Factures du dossier' });
    for (const number of ['F-2026-0712', '20261184', 'F-2026-0790']) {
      const code = await within(element).findByText(number);
      expect(code.tagName).toBe('CODE');
      expect(code).toHaveAttribute('role', 'none');
    }
    expect(clickToCallNumbers(element)).toEqual([]);
  });
});

it('proposes a plan in a window over the debtor, then shows it in the tab « Échéancier » (21/12/2026)', async () => {
  openAs('cl', '/debiteurs/demo');
  await userEvent.click(await screen.findByRole('button', { name: 'Proposer un échéancier' }));
  // Bâtiplus already has a plan waiting for its creditor: one open plan per case, so the window changes it.
  const window = await screen.findByRole('dialog', { name: 'Modifier l’échéancier' });
  expect(within(window).getByText(/Un échéancier est déjà en cours pour ce débiteur/u)).toBeVisible();
  // Still on the debtor: no page left.
  expect(screen.getByRole('heading', { level: 1, name: 'Bâtiplus SAS' })).toBeInTheDocument();
  await userEvent.click(within(window).getByRole('button', { name: /^6 mois/ }));
  await userEvent.click(within(window).getByRole('button', { name: 'Remplacer le plan' }));
  await confirmWith('Remplacer le plan');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(screen.getByRole('tab', { name: 'Échéancier' })).toHaveAttribute('aria-selected', 'true'));
  // The new version first, in six installments; the one it replaced under it, cancelled.
  expect(await screen.findByRole('heading', { name: 'Échéancier en cours' })).toBeVisible();
  const [running] = await screen.findAllByRole('list', { name: 'Mensualités' });
  expect(within(running!).getAllByRole('listitem')).toHaveLength(6);
});
it('lists the contacts of the debtor, guesses who an address belongs to, and adds one proposed by a click (22/12/2026)', async () => {
  openAs('cl', '/debiteurs/demo?onglet=contacts');
  const table = within(await screen.findByRole('table', { name: /Contacts/ }));
  expect(table.getAllByText('Julien FERRAND')[0]).toBeVisible();
  const list = within(await screen.findByRole('list', { name: 'Contacts proposés' }));
  // The name comes from the address, without a word on where it comes from; the first address is the one suggested by default.
  expect(list.getByText('Paul GARNIER')).toBeVisible();
  expect(within(list.getAllByRole('listitem')[0]!).getByText('Suggéré par défaut')).toBeVisible();
  await userEvent.click(within(list.getAllByRole('listitem')[0]!).getByRole('button', { name: /^Ajouter/ }));
  expect(await screen.findByText('Contact ajouté au dossier, à vérifier.')).toBeVisible();
  await waitFor(() => expect(screen.getByRole('table', { name: /Contacts/ })).toHaveTextContent('paul.garnier@societe-exemple.example'));
});
it('searches the e-mails and phones of a company by SIRET as the tab opens, and says nothing of where a contact comes from (23/12/2026)', async () => {
  openAs('cl', '/debiteurs/demo?onglet=contacts');
  const list = within(await screen.findByRole('list', { name: 'Contacts proposés' }));
  expect(await list.findByText('04 78 00 00 02')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Relancer la recherche' })).toBeNull();
  expect(document.body.textContent).not.toMatch(/nom supposé|Fournie par le créancier/u);
  // Once for this SIRET: the API refuses another one.
  expect((await call('cl', '/cases/demo/contact-suggestions/search', {})).status).toBe(409);
});
it('starts a failed search again by a click only: each one counts in the subscription (23/12/2026)', async () => {
  let asked = 0;
  let search = 'FAILED';
  server.use(
    http.get('/api/cases/demo/contact-suggestions', () =>
      HttpResponse.json({
        state: 'READ',
        checkedAt: null,
        search,
        searchedAt: `2026-12-23T09:00:0${asked}.000Z`,
        failure: search === 'FAILED' ? 'QUOTA' : null,
        emails: [],
        phones: [],
      }),
    ),
    http.post('/api/cases/demo/contact-suggestions/search', () => {
      asked += 1;
      search = 'READ';
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openAs('cl', '/debiteurs/demo?onglet=contacts');
  const again = await screen.findByRole('button', { name: 'Relancer la recherche' });
  // Why it failed, in words the firm can act on (24/12/2026), and never « nothing found ».
  expect(screen.getByText(/Le quota de votre abonnement Société Contacts est atteint/u)).toBeVisible();
  expect(screen.queryByText(/Aucun nouvel e-mail/u)).toBeNull();
  expect(asked).toBe(0);
  await userEvent.click(again);
  expect(await screen.findByText('Aucun nouvel e-mail ni téléphone trouvé pour ce SIRET.')).toBeVisible();
  expect(asked).toBe(1);
});
it('says how to have the contacts of a company whose SIRET is unknown (24/12/2026)', async () => {
  server.use(
    http.get('/api/cases/demo/contact-suggestions', () =>
      HttpResponse.json({ state: 'NOT_A_COMPANY', checkedAt: null, search: 'NONE', searchedAt: null, failure: null, emails: [], phones: [] }),
    ),
  );
  openAs('cl', '/debiteurs/demo?onglet=contacts');
  expect(await screen.findByText(/La recherche ne concerne que les sociétés dont le SIRET est connu/u)).toBeVisible();
});
it('never lets 3CX take an invoice number of the history for a phone number (24/12/2026)', async () => {
  const demo = (await (await call('cl', '/cases/demo')).json()) as CaseDetail;
  const first = demo.invoices[0]!;
  server.use(
    http.get('/api/cases/demo', () =>
      HttpResponse.json({
        ...demo,
        invoices: [{ ...first, number: '4821097' }, ...demo.invoices.slice(1)],
        history: [{ ...demo.history[0]!, title: 'Relance envoyée pour 4821097', detail: 'Reste dû sur 4821097 après paiement' }],
      }),
    ),
  );
  openAs('cl', '/debiteurs/demo?onglet=historique');
  const title = await screen.findByText(wholeText('Relance envoyée pour 4821097'));
  expect(clickToCallNumbers(title.closest('li') ?? title)).toEqual([]);
});
it('is one module with the main contact: beside the other tabs, whole in « Contacts », never twice (23/12/2026)', async () => {
  openAs('cl', '/debiteurs/demo?onglet=contacts');
  const card = within((await screen.findByRole('heading', { name: 'Contacts' })).closest('section')!);
  expect(card.getAllByText('Julien FERRAND')[0]).toBeVisible();
  expect(card.getByText('69007 Lyon')).toBeVisible();
  // An address set aside is there too, never to be written to.
  expect(card.getByText('Adresse invalide')).toBeVisible();
  expect(card.queryByRole('button', { name: 'Écrire à j.ferrand@batiplus.fr' })).toBeNull();
  expect(screen.queryByText('Coordonnées synchronisées avec 3CX')).toBeNull();
  await userEvent.click(screen.getByRole('tab', { name: /Vue d’ensemble/ }));
  expect(await screen.findByText('Coordonnées synchronisées avec 3CX')).toBeVisible();
  expect(screen.getAllByRole('heading', { name: 'Contacts' })).toHaveLength(1);
});
