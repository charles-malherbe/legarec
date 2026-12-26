import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { draftLater, mailState, resetMessages } from '../../mocks/routes/messages';
import { axeViolations, figureText } from '../../../../../packages/ui/src/testing';
import { call, mockApi, openAs, pick } from '../../testing';
import { acwText, callReducer, idle, nextCall, qualificationErrors } from './callMachine';

vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
const server = mockApi();
beforeEach(() => {
  resetCalls();
  resetMessages();
  resetCases();
});
const inDialog = async () => within(await screen.findByRole('alertdialog'));
const complete = { promise: 100, invoices: ['F'], paymentReference: 'X', editing: false };

describe('call machine', () => {
  it('counts down to the call prepared, which the page then dials without keeping the announcement', () => {
    let state = callReducer({ ...idle(), announced: true }, { type: 'saved', next: 'b' });
    for (let i = 0; i < 6; i += 1) state = callReducer(state, { type: 'tick' });
    // At the end it waits for the page, which alone can dial: nothing is timed before.
    expect(state).toMatchObject({ preview: 0, inCall: false, announced: false, caseId: 'b' });
    expect(callReducer(state, { type: 'dial' })).toMatchObject({ preview: null, inCall: true, secs: 0 });
    expect(callReducer(idle('a'), { type: 'saved', next: null })).toEqual(idle('a'));
    const paused = callReducer(callReducer(idle(), { type: 'saved', next: 'b' }), { type: 'previewPause' });
    expect(callReducer(paused, { type: 'tick' }).preview).toBe(5);
  });
  it('goes to the next debtor not qualified yet, never back to one who is', () => {
    const line = (caseId: string, done = false) => ({ caseId, doneOutcome: done ? ('ABSENT' as const) : null });
    const queue = [line('a'), line('b', true), line('c')];
    expect([nextCall(queue, 'a'), nextCall(queue, 'c'), nextCall([line('a'), line('b', true)], 'a')]).toEqual(['c', 'a', null]);
  });
  it('tracks hold, after-call time and transfers', () => {
    const inCall = { ...idle(), inCall: true, secs: 10 };
    expect(callReducer(callReducer(inCall, { type: 'hold' }), { type: 'tick' })).toMatchObject({ secs: 10, holdSecs: 1 });
    expect(callReducer(inCall, { type: 'transfer', to: 'A', mode: 'direct' })).toMatchObject({ inCall: false, transfer: { pending: false } });
    const announced = callReducer(inCall, { type: 'transfer', to: 'A', mode: 'announced' });
    expect(callReducer(announced, { type: 'transferCancel' })).toMatchObject({ inCall: true, transfer: null, hold: false });
    expect(acwText(20)).toBe('reste 00:40');
    expect(acwText(75)).toBe('temps dépassé de 00:15');
  });
  it('lists every blocking point', () => {
    expect(qualificationErrors(idle(), complete)).toHaveLength(1);
    expect(qualificationErrors({ ...idle(), outcome: 'PROMISE_TO_PAY' }, { ...complete, promise: 0, invoices: [] })).toHaveLength(2);
    expect(qualificationErrors({ ...idle(), outcome: 'ABSENT', secs: 3 }, complete)[0]).toMatch(/annonce/);
    expect(qualificationErrors({ ...idle(), outcome: 'ABSENT', secs: 3, announced: true }, complete)).toEqual([]);
    // Nobody answered: nothing to announce, and nothing false to tick.
    expect(qualificationErrors({ ...idle(), outcome: 'NO_ANSWER', secs: 3 }, complete)).toEqual([]);
  });
});

describe('calls', () => {
  it('qualifies with the keyboard, then undoes the saved file', async () => {
    openAs('cl', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    await userEvent.keyboard('6');
    expect(await screen.findByText('Code 3CX : ABSENT')).toBeVisible();
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByText(/Fiche enregistrée pour Bâtiplus SAS : absent/)).toBeVisible();
    expect(await screen.findByText('Composition prévisualisée · 3CX')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByText('Code 3CX : ABSENT')).toBeVisible();
  });
  it('never applies an AI suggestion by itself and can undo it', async () => {
    openAs('cl', '/appels');
    expect(await screen.findByText('Assistant IA · après l’appel')).toBeVisible();
    expect(screen.getByText('À qualifier')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Raccrocher' }));
    // Asked by « Résumer » alone (question 362).
    await userEvent.click(await screen.findByRole('button', { name: 'Résumer' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Appliquer à la fiche' }));
    expect(await screen.findByText('Code 3CX : PROMESSE')).toBeVisible();
    expect(callState.decisions).toEqual(['ACCEPTED']);
    expect(screen.getByText(/vérifiez le résultat/)).toBeVisible();
  });
  it('hides the assistant when it is disabled and pauses it without announcement', async () => {
    callState.aiEnabled = false;
    openAs('cl', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    expect(screen.queryByText(/Assistant IA/)).toBeNull();
  });
  it('pauses the transcription until the recording is announced', async () => {
    openAs('cl', '/appels');
    await userEvent.click(await screen.findByLabelText(/Annonce de l’enregistrement/));
    expect(screen.getByText('Assistant IA · en attente du consentement')).toBeVisible();
    expect(screen.queryByText(/gros retard de chantier/)).toBeNull();
  });
  it('confirms a coordinate correction with its origin', async () => {
    openAs('cl', '/appels');
    await userEvent.click(await screen.findByRole('button', { name: 'Corriger 06 12 48 77 03' }));
    const field = screen.getByLabelText('Numéro');
    await userEvent.clear(field);
    await userEvent.type(field, '04 72 18 45 90');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la coordonnée' }));
    expect(screen.getByText('Ce numéro est déjà enregistré pour ce débiteur.')).toBeVisible();
    await userEvent.clear(field);
    await userEvent.type(field, '06 11 22 33 44');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la coordonnée' }));
    const dialog = await inDialog();
    expect(dialog.getByText('Donnée pendant l’appel')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Remplacer' }));
    expect(await screen.findByText('06 11 22 33 44')).toBeVisible();
  });
  it('switches to manual mode when 3CX is down', async () => {
    callState.tcx = 'DOWN';
    callState.active = false;
    openAs('cl', '/appels');
    expect(await screen.findByText('3CX injoignable')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Appeler' })).toBeDisabled();
  });
  it('opens the debtor file when a known caller is answered', async () => {
    callState.incoming = true;
    openAs('cl', '/');
    await userEvent.click(await screen.findByRole('button', { name: /Décrocher/ }));
    expect(await screen.findByRole('heading', { name: 'Bâtiplus SAS' })).toBeVisible();
  });
  it('refuses the Director, and opens the queue to the delegated Developer', async () => {
    const sheet = { outcome: 'NO_ANSWER', tcxCode: 'NON_REPONSE', interlocutor: '', notes: '', months: null, recall: null, announced: false, sendRecap: false };
    const body = { ...sheet, promise: null, alreadyPaid: null, dispute: null, absent: null };
    expect((await call('ad', '/calls/demo/qualification', body)).status).toBe(403);
    // The delegated Developer reads the queue as the manager (question 410).
    expect((await call('dev', '/calls')).status).toBe(200);
  });
});

describe('e-mails', () => {
  it('answers from the professional mailbox after confirmation, never from the shared one', async () => {
    openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('button', { name: 'Brouillon IA' }));
    expect(screen.getByRole('textbox', { name: 'Votre réponse' })).toHaveTextContent('Merci pour votre message');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    const dialog = await inDialog();
    expect(dialog.getByText(/cl@legarec\.fr/)).toBeVisible();
    expect(dialog.queryByText(/recouvrement@/)).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText(/Votre réponse · à l’instant/)).toBeVisible();
  });
  it('asks the assistant for a draft, then inserts it by a click, never by itself', async () => {
    draftLater('m1');
    openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('button', { name: 'Brouillon IA' }));
    expect(await screen.findByText('Brouillon IA demandé : il s’affiche ici dans quelques instants.')).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Votre réponse' })).not.toHaveTextContent('Merci pour votre message');
    const ready = screen.getByRole('button', { name: 'Brouillon IA' });
    await waitFor(() => expect(ready).toBeEnabled());
    await userEvent.click(ready);
    expect(screen.getByRole('textbox', { name: 'Votre réponse' })).toHaveTextContent('Merci pour votre message, bien reçu');
    expect(screen.getByRole('button', { name: 'Brouillon IA inséré' })).toBeDisabled();
  });
  it('shows an OVH failure with a retry, without falling back to another service', async () => {
    mailState.failNext = true;
    openAs('cl', '/e-mails');
    await userEvent.type(await screen.findByLabelText('Votre réponse'), 'Bonjour');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText('Échec de l’envoi par OVH')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Nouvelle tentative' })).toBeVisible();
  });
  it('reads the mailboxes at once on « Actualiser », without waiting for the five minutes (23/12/2026)', async () => {
    const before = mailState.syncedAt;
    openAs('cl', '/e-mails');
    const button = await screen.findByRole('button', { name: 'Actualiser' });
    await userEvent.click(button);
    expect(await screen.findByText('E-mails relevés.', undefined, { timeout: 8_000 })).toBeVisible();
    expect(mailState.syncedAt).not.toBe(before);
    expect(screen.getByText('Synchronisée il y a 0 min')).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actualiser' })).toBeEnabled());
  });
  it('blocks sending when the hourly quota is reached', async () => {
    mailState.sentThisHour = 200;
    openAs('cl', '/e-mails');
    await userEvent.type(await screen.findByLabelText('Votre réponse'), 'Bonjour');
    expect(screen.getByText(/Quota OVH atteint/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  });
  it('filters debtor portal messages and flags unverified ones', async () => {
    openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('tab', { name: /Espace paiement/ }));
    expect(await screen.findByText(/« non vérifié »/)).toBeVisible();
  });
  it('shows the signature at the end of the message being written, without any mobile number nor link', async () => {
    openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('button', { name: /Rédiger/ }));
    // Under the text, in the frame of the editor: of an answer, then of a new message, which takes the place of the list.
    for (const name of [/^Votre réponse/, /^Message/]) {
      if (name.test('Message')) await userEvent.click(screen.getByRole('button', { name: /Rédiger/ }));
      const frame = (await screen.findByLabelText(name, { selector: '[role="textbox"]' }, { timeout: 5000 })).closest<HTMLElement>(
        'div:has(> [role="toolbar"])',
      )!;
      const signature = within(within(frame).getByRole('group', { name: 'Signature du message' }));
      expect(signature.getByText('Bien cordialement,')).toBeVisible();
      expect(await signature.findByText(/01 87 88 02 98, poste 101/)).toBeVisible();
      expect(signature.queryByText(/06 |07 /)).toBeNull();
      expect(signature.queryByRole('link')).toBeNull();
    }
  });
  it('finds a known address in « Destinataire » and files the message with its case or its creditor (07/12/2026)', async () => {
    const sent: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/emails/messages'))
        void request
          .clone()
          .json()
          .then((body) => sent.push(body));
    });
    const write = async (search: string, option: RegExp) => {
      await userEvent.click(await screen.findByRole('button', { name: /Rédiger/ }));
      const form = within((await screen.findByRole('heading', { name: 'Nouveau message' })).closest('section')!);
      await userEvent.type(form.getByLabelText(/^Destinataire/), search);
      await userEvent.click((await form.findAllByRole('option', { name: option }))[0]!);
      await userEvent.type(form.getByLabelText(/^Objet/), 'Point');
      await userEvent.type(form.getByLabelText(/^Message/), 'Bonjour');
      await userEvent.click(form.getByRole('button', { name: 'Envoyer' }));
      return within(await screen.findByRole('alertdialog'));
    };
    openAs('cl', '/e-mails');
    // A debtor: the address of a case acted on, filed with that case.
    let dialog = await write('batiplus', /compta@batiplus\.example/);
    expect(screen.getByText(/^Rattaché au dossier/)).toBeVisible();
    expect(dialog.getByText('Dossier')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer' }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ to: 'compta@batiplus.example', caseId: 'demo' }));
    // A creditor: its contact, filed with it, outside any case.
    dialog = await write('besson', /c\.besson@materiauxdelta\.example/);
    expect(dialog.getByText('Créancier')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer' }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ to: 'c.besson@materiauxdelta.example', caseId: null, creditorId: expect.any(String) }));
    // The API keeps a creditor's link to its own contacts.
    const body = { to: 'x@exemple.fr', subject: 'a', paragraphs: ['b'], caseId: null, creditorId: 'md' };
    expect((await call('cl', '/emails/messages', body)).status).toBe(422);
    expect((await call('cl', '/emails/recipients', { query: 'b' })).status).toBe(422);
  });
  it('forwards a message to a colleague after confirmation', async () => {
    openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('button', { name: 'Transférer' }));
    const panel = within(await screen.findByRole('region', { name: 'Transférer le message' }));
    const forward = panel.getByRole('button', { name: 'Transférer' });
    expect(forward).toBeDisabled();
    await pick(await panel.findByRole('combobox', { name: 'Collègue' }), 'Marie DUBREUIL');
    await userEvent.click(panel.getByRole('combobox', { name: 'Collègue' }));
    expect(screen.queryByRole('option', { name: 'Nora PETIT' })).toBeNull();
    await userEvent.type(panel.getByRole('textbox', { name: /Note/ }), 'Pour information');
    await userEvent.click(forward);
    const dialog = await inDialog();
    expect(dialog.getByText('Transférer ce message à Marie DUBREUIL ?')).toBeVisible();
    expect(dialog.getByText(/mdu@legarec\.fr/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Transférer' }));
    expect(await screen.findByText('Message transféré à Marie DUBREUIL.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Transférer le message' })).toBeNull();
    expect((await call('cl', '/emails/m1/forward', { to: 'dev' })).status).toBe(422);
    expect((await call('hb', '/emails/m1/forward', { to: 'ad' })).status).toBe(403);
  });
  it('forwards a message outside the firm after a confirmation that says so (question 291)', async () => {
    openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('button', { name: 'Transférer' }));
    const panel = within(await screen.findByRole('region', { name: 'Transférer le message' }));
    await userEvent.selectOptions(panel.getByRole('combobox', { name: 'Destinataire' }), 'Une adresse extérieure');
    const forward = panel.getByRole('button', { name: 'Transférer' });
    expect(forward).toBeDisabled();
    expect(panel.getByText(/Le message sort du cabinet/)).toBeVisible();
    const field = panel.getByRole('textbox', { name: /Adresse e-mail/ });
    // An address of the firm: a colleague is chosen in the list.
    await userEvent.type(field, 'mdu@legarec.fr');
    expect(panel.getByText('Pour un collègue, choisissez « Un collègue du cabinet ».')).toBeVisible();
    expect(forward).toBeDisabled();
    await userEvent.clear(field);
    await userEvent.type(field, 'Conseil@Avocats.example');
    await userEvent.click(forward);
    const dialog = await inDialog();
    expect(dialog.getByText('Transférer ce message hors du cabinet, à conseil@avocats.example ?')).toBeVisible();
    expect(dialog.getByText(/journal d’audit/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Transférer hors du cabinet' }));
    expect(await screen.findByText('Message transféré à conseil@avocats.example.')).toBeVisible();
    // The simulation refuses as the API does: the debtor, an address of the firm, both recipients or none.
    for (const body of [{ address: 'j.ferrand@batiplus.example' }, { address: 'mdu@legarec.fr' }, { to: 'mdu', address: 'a@b.example' }, {}])
      expect((await call('cl', '/emails/m1/forward', body)).status, JSON.stringify(body)).toBe(422);
  });
  it('says why the API refused an answer, closes the confirmation and sends nothing else (12/12/2026)', async () => {
    mailState.refuseNext = 'NO_MAILBOX';
    openAs('cl', '/e-mails');
    await userEvent.type(await screen.findByLabelText('Votre réponse'), 'Bonjour');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText('Réponse non envoyée')).toBeVisible();
    expect(screen.getByText(/Paramètres techniques › Boîtes e-mail/)).toBeVisible();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByText(/L’action n’a pas abouti/)).toBeNull();
  });
  it('says why a new message or a forward was refused, never as a failure of OVH', async () => {
    mailState.refuseNext = 'NOT_A_CONTACT';
    openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('button', { name: /Rédiger/ }));
    const form = within((await screen.findByRole('heading', { name: 'Nouveau message' })).closest('section')!);
    await userEvent.type(form.getByLabelText(/^Destinataire/), 'quelqu.un@exemple.fr');
    await userEvent.type(form.getByLabelText(/^Objet/), 'Point');
    await userEvent.type(form.getByLabelText(/^Message/), 'Bonjour');
    await userEvent.click(form.getByRole('button', { name: 'Envoyer' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer' }));
    expect(await form.findByText(/n’est pas un contact enregistré/)).toBeVisible();
    expect(form.queryByText(/a refusé l’envoi/)).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await userEvent.click(form.getByRole('button', { name: 'Annuler' }));
    // A forward to the debtor's address: refused with its reason, nothing to try again.
    await userEvent.click(await screen.findByRole('button', { name: 'Transférer' }));
    const panel = within(await screen.findByRole('region', { name: 'Transférer le message' }));
    await userEvent.selectOptions(panel.getByRole('combobox', { name: 'Destinataire' }), 'Une adresse extérieure');
    await userEvent.type(panel.getByRole('textbox', { name: /Adresse e-mail/ }), 'j.ferrand@batiplus.example');
    await userEvent.click(panel.getByRole('button', { name: 'Transférer' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Transférer hors du cabinet' }));
    expect(await panel.findByText('Message non transféré')).toBeVisible();
    expect(panel.getByText(/celle d’un débiteur/)).toBeVisible();
  });
  it('offers the account statement with an e-mail of a case only, and counts its messages in good French', async () => {
    openAs('cl', '/e-mails');
    expect(await screen.findByRole('checkbox', { name: 'Joindre le relevé de compte' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: /Espace paiement/ }));
    expect(await screen.findByText(/^1 message( ·|$)/)).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: 'Joindre le relevé de compte' })).toBeNull();
  });
  it('starts again from the first page when a filter changes', async () => {
    const base = (await (await call('cl', '/emails')).json()) as { threads: Record<string, unknown>[] };
    const threads = Array.from({ length: 30 }, (_, index) => ({
      ...base.threads[0],
      id: `x${index}`,
      subject: `Message numéro ${index + 1}`,
      unread: false,
      category: index % 2 ? 'DISPUTE' : 'OTHER',
      ai: null,
    }));
    server.use(http.get('/api/emails', () => HttpResponse.json({ ...base, threads, total: threads.length })));
    openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('button', { name: 'Page suivante' }));
    const list = () => within(screen.getByRole('list', { name: 'Messages' }));
    expect(await list().findByText('Message numéro 26')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: /À traiter/ }));
    expect(await list().findByText('Message numéro 2')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
  });
  it('shows the whole subject in the list, cuts the excerpt only, and heads the list with its folder (13/12/2026)', async () => {
    openAs('cl', '/e-mails');
    const list = within(await screen.findByRole('list', { name: 'Messages' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Boîte de réception' })).toBeVisible();
    expect(screen.getByText(/^7 messages · 7 plus récents sur 128$/)).toBeVisible();
    // An amount or a reference in a subject stays whole, on several lines if need be.
    for (const text of ['Re: Relance – factures F-2026-0712, 0745, 0790', 'Avis de virement – 12 500 €']) {
      const subject = list.getByText(figureText(text));
      expect(subject).not.toHaveAttribute('data-excerpt');
      expect(subject).not.toHaveClass('ellipsis');
    }
    expect(list.getByText(/^Bonjour Madame Laurent, Suite à notre échange/)).toHaveAttribute('data-excerpt');
    // Unread: said to a screen reader, not by the bold alone.
    expect(list.getByText('Julien Ferrand')).toHaveTextContent('Julien Ferrand (non lu)');
  });
  it('counts nothing while the mailbox cannot be read, and reads it again on « Réessayer » (13/12/2026)', async () => {
    server.use(http.get('/api/emails', () => HttpResponse.json({ code: 'INTERNAL' }, { status: 500 })));
    openAs('cl', '/e-mails');
    expect(await screen.findByRole('button', { name: 'Réessayer' }, { timeout: 5000 })).toBeVisible();
    // Neither empty figures, nor « 0 » in the tabs or the list, nor a pane that asks to choose a message.
    expect(screen.queryByRole('button', { name: 'Statistiques' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Indicateurs e-mails' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Tous' })).toBeVisible();
    expect(screen.queryByText(/^0 message/)).toBeNull();
    expect(screen.queryByText(/Aucun message sélectionné/)).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Boîte de réception' })).toBeVisible();
    server.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByRole('list', { name: 'Messages' })).toBeVisible();
    expect(screen.getByRole('tab', { name: /^Tous\s*7$/ })).toBeVisible();
  });
  it('keeps the figures away until « Statistiques » asks for them, then puts them away again (26/12/2026)', async () => {
    openAs('cl', '/e-mails');
    await screen.findByRole('list', { name: 'Messages' });
    expect(screen.queryByRole('region', { name: 'Indicateurs e-mails' })).toBeNull();
    const button = screen.getByRole('button', { name: 'Statistiques' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const figures = within(screen.getByRole('region', { name: 'Indicateurs e-mails' }));
    for (const label of ['Non lus', 'À traiter', 'Délai de réponse moyen', 'Envoyés automatiquement']) expect(figures.getByText(label)).toBeVisible();
    await userEvent.click(button);
    expect(screen.queryByRole('region', { name: 'Indicateurs e-mails' })).toBeNull();
  });
  it('heads the drafts and the automatic e-mails with their folder and their count (13/12/2026)', async () => {
    openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('button', { name: /^Brouillons/ }));
    expect(screen.getByRole('heading', { level: 2, name: 'Brouillons' })).toBeVisible();
    expect(await screen.findByText('Aucun brouillon')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /^Relances auto/ }));
    expect(screen.getByRole('heading', { level: 2, name: 'Relances auto.' })).toBeVisible();
    expect(screen.getByText('4 e-mails')).toBeVisible();
  });
  it('names the attachment, and sets the answer apart under its own title (13/12/2026)', async () => {
    openAs('cl', '/e-mails');
    const answer = await screen.findByRole('region', { name: 'Répondre à Julien Ferrand · de cl@legarec.fr' });
    expect(within(answer).getByRole('textbox', { name: 'Votre réponse' })).toBeVisible();
    expect(within(answer).getByRole('button', { name: 'Envoyer' })).toBeVisible();
    // The address breaks at its dots on a narrow screen, and still reads whole.
    expect(screen.getByText(/^<j\.ferrand@batiplus\.example>$/)).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: /Espace paiement/ }));
    expect((await screen.findByText('justificatif.pdf')).parentElement).toHaveTextContent(/^Pièce jointe : justificatif\.pdf$/);
    // An unverified message of the debtor portal is answered by e-mail, from the professional address.
    expect(screen.getByRole('region', { name: 'Répondre à Bâtiplus SAS · de cl@legarec.fr' })).toBeVisible();
  });
  it('passes axe with a message open, then with the forward panel and the new message (13/12/2026)', async () => {
    const { container } = openAs('cl', '/e-mails');
    await screen.findByRole('region', { name: /^Répondre à Julien Ferrand/ });
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Transférer' }));
    await screen.findByRole('region', { name: 'Transférer le message' });
    await userEvent.click(screen.getByRole('button', { name: /Rédiger/ }));
    await screen.findByRole('heading', { name: 'Nouveau message' });
    expect(await axeViolations(container)).toEqual([]);
  });
  it('passes axe in the drafts and the automatic e-mails (13/12/2026)', async () => {
    const { container } = openAs('cl', '/e-mails');
    await userEvent.click(await screen.findByRole('button', { name: /^Brouillons/ }));
    await screen.findByText('Aucun brouillon');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: /^Relances auto/ }));
    await screen.findByText('4 e-mails');
    expect(await axeViolations(container)).toEqual([]);
  });
  it('opens on the tab and the folder named in the address (14/12/2026)', async () => {
    openAs('cl', '/e-mails?onglet=espace-debiteur');
    expect(await screen.findByRole('tab', { name: /Espace paiement/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(/^1 message( ·|$)/)).toBeVisible();
  });
  it('opens on the archived messages with ?boite=archives (14/12/2026)', async () => {
    openAs('cl', '/e-mails?boite=archives');
    expect(await screen.findByRole('heading', { level: 2, name: 'Archivés' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Archivés' })).toHaveAttribute('aria-current', 'true');
  });
  it('says when the filters, not the folder, leave the list empty, and clears them (14/12/2026)', async () => {
    openAs('cl', '/e-mails');
    await screen.findByRole('list', { name: 'Messages' });
    await userEvent.click(screen.getByRole('tab', { name: /Espace paiement/ }));
    await userEvent.selectOptions(screen.getByLabelText('Étiquette'), 'BOUNCE');
    expect(await screen.findByText('Aucun e-mail avec ces filtres')).toBeVisible();
    expect(screen.queryByText('Boîte vide')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Effacer les filtres' }));
    expect(await screen.findByRole('list', { name: 'Messages' })).toBeVisible();
    expect(screen.getByRole('tab', { name: /^Tous/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Étiquette')).toHaveValue('all');
  });
  it('moves between the messages with the arrows, opens one, and comes back to it from the pane (14/12/2026)', async () => {
    const { container } = openAs('cl', '/e-mails');
    const rows = within(await screen.findByRole('list', { name: 'Messages' })).getAllByRole('button');
    rows[0]!.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(rows[1]).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(rows.at(-1)).toHaveFocus();
    await userEvent.keyboard('{Home}{ArrowUp}');
    expect(rows[0]).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(await screen.findByRole('heading', { level: 2, name: 'Contestation facture F-2026-0874' })).toBeVisible();
    expect(rows[1]).toHaveAttribute('aria-current', 'true');
    // Below 1280 px, the pane replaces the list until « Retour à la liste », which brings the focus back to the message.
    expect(container.querySelector('[data-reading]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Retour à la liste' }));
    expect(container.querySelector('[data-reading]')).toBeNull();
    await waitFor(() => expect(rows[1]).toHaveFocus());
  });
  it('scopes messages and answers by role', async () => {
    const { threads } = (await (await call('hb', '/emails')).json()) as { threads: { id: string }[] };
    expect(threads.map((item) => item.id)).toEqual(['m2', 'm4']);
    expect((await call('hb', '/emails/m1/replies', { text: 'x' })).status).toBe(403);
    expect((await call('ad', '/emails/m1/replies', { text: 'x' })).status).toBe(403);
    expect((await call('dev', '/emails')).status).toBe(200);
  });
});

describe('SMS', () => {
  it('starts a new SMS with its button or N, with undo, and shows the STOP rate', async () => {
    openAs('cl', '/sms');
    const field = await screen.findByLabelText('Votre SMS');
    expect(screen.getByText(figureText(/^0,6.%$/u))).toBeVisible();
    expect(screen.getByText('8 numéros sur 30 jours')).toBeVisible();
    await userEvent.type(field, 'Bonjour');
    await userEvent.click(screen.getByRole('button', { name: /Nouveau SMS/ }));
    expect(field).toHaveFocus();
    expect(field).toHaveValue('');
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    expect(field).toHaveValue('Bonjour');
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard('n');
    expect(field).toHaveFocus();
    expect(field).toHaveValue('');
  });
  it('offers no action on a read-only conversation', async () => {
    openAs('ad', '/sms');
    expect(await screen.findByText(/^Lecture seule/)).toBeVisible();
    for (const name of [/Nouveau SMS/, /Appeler/, /Enregistrer une promesse/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
      expect(screen.queryByRole('link', { name })).toBeNull();
    }
  });
  it('warns when a character drops the limit to 70 and confirms the billing', async () => {
    openAs('cl', '/sms');
    await userEvent.type(await screen.findByLabelText('Votre SMS'), 'Reçu, peut-être demain');
    expect(screen.getByText(/ç ê font passer/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect((await inDialog()).getByText(/SMS · \d+ caractères/)).toBeVisible();
  });
  it('links an unknown number to a case', async () => {
    openAs('cl', '/sms');
    await userEvent.click(await screen.findByRole('tab', { name: /Non rattachés/ }));
    await userEvent.type(await screen.findByLabelText('Rattacher à un dossier'), 'batiplus');
    await userEvent.click(await screen.findByRole('option', { name: /^Bâtiplus SAS/ }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Rattacher' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: /Non rattachés/ })).toHaveTextContent('0'));
  });
  it('shows STOP and keeps quick answers in the 160-character alphabet', async () => {
    openAs('cl', '/sms');
    await userEvent.click(await screen.findByRole('button', { name: /Nordis Logistique/ }));
    expect(screen.getByText(/a répondu STOP/)).toBeVisible();
    for (const chip of ['RIB / espace de paiement', 'Confirmer une promesse', 'Proposer un échéancier', 'Demander un rappel']) {
      await userEvent.click(screen.getByRole('button', { name: chip }));
      expect(screen.queryByText(/font passer le SMS/)).toBeNull();
    }
  });
  it('lifts a STOP after the manager confirms that the debtor asked again; never the officer', async () => {
    const { threads } = (await (await call('hb', '/sms')).json()) as { threads: { canLift?: boolean }[] };
    expect(threads.some((item) => item.canLift)).toBe(false);
    openAs('cl', '/sms');
    await userEvent.click(await screen.findByRole('button', { name: /Nordis Logistique/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Lever le STOP' }));
    const dialog = await inDialog();
    expect(dialog.getByRole('button', { name: 'Lever le STOP' })).toBeDisabled();
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Le débiteur a demandé à recevoir de nouveau des SMS' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Lever le STOP' }));
    await waitFor(() => expect(screen.queryByText(/a répondu STOP/)).toBeNull());
    expect(screen.getByText('Actif')).toBeVisible();
  });
  it('keeps unlinked numbers for the Collection manager', async () => {
    const { threads } = (await (await call('hb', '/sms')).json()) as { threads: { linked: boolean }[] };
    expect(threads.every((item) => item.linked)).toBe(true);
  });
});
