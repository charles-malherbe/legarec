import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DebtorCase, PaymentInfo } from '@legarec/contracts';
import { PUBLIC_DATA } from '@legarec/platform';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import QRCode from 'qrcode';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { clickToCallNumbers } from '../../../packages/ui/src/testing';
import { App } from './app/App';
import { handlers, openSession, resetDebtors, unverified } from './mocks/handlers';

// The viewer draws on a canvas jsdom has not.
vi.mock('@legarec/ui/VisionneuseMoteur.tsx', () => ({ default: ({ name }: { name: string }) => <div role="region" aria-label={name} /> }));
// The calendar of a date field asks the State for its public holidays: never the real register in a test.
const server = setupServer(
  ...handlers,
  http.get(`${PUBLIC_DATA.holidays}/:year`, () => HttpResponse.json({})),
);
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterAll(() => server.close());
beforeEach(() => resetDebtors());
const open = (path = '/', debtor: string | null = null) => {
  openSession(debtor);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
};
const call = (path: string, body?: unknown) =>
  fetch(`/api/debtor${path}`, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
const inDialog = async () => within(await screen.findByRole('alertdialog'));
/** What a run of boxes holds, read box by box: those of `ChampCases` (« SIREN, chiffre 1 sur 9 ») or of `ChampCode` (« Lettre 1 sur 4 »). */
const boxesOf = (label: string) => within(screen.getByRole('group', { name: label })).getAllByRole('textbox');
const boxes = (label: string) =>
  boxesOf(label)
    .map((box) => (box as HTMLInputElement).value)
    .join('');
const first = async (label: string) => within(await screen.findByRole('group', { name: label })).getAllByRole('textbox')[0]!;
const access = (value: string, code: string, kind = 'SIREN') => call('/access', { identifier: { kind, value }, code, remember: false });

it('opens the file with a SIREN and a lowercase code, never in the URL', async () => {
  open();
  await userEvent.type(await first('SIREN'), '732829320');
  await userEvent.type(await first('Code d’accès'), 'kxpm');
  expect(boxes('SIREN')).toBe('732829320');
  expect(boxes('Code d’accès')).toBe('KXPM');
  expect(await first('Code d’accès')).toHaveAttribute('type', 'text');
  await userEvent.click(screen.getByRole('button', { name: 'Accéder à mon dossier' }));
  expect(await screen.findByRole('heading', { name: 'Bonjour Monsieur Durand' })).toBeVisible();
  expect(window.location.href).not.toMatch(/KXPM|732/);
});
it('opens the page of the link once signed in: the plan of the e-mail that proposes it (question 210)', async () => {
  open('/espace/echeancier');
  await userEvent.type(await first('SIREN'), '732829320');
  await userEvent.type(await first('Code d’accès'), 'KXPM');
  await userEvent.click(screen.getByRole('button', { name: 'Accéder à mon dossier' }));
  expect(await screen.findByText('Aucun échéancier')).toBeVisible();
});
it('checks the SIREN key and the code', async () => {
  open();
  await userEvent.type(await first('SIREN'), '732829321');
  await userEvent.type(await first('Code d’accès'), 'KOIM');
  await userEvent.click(screen.getByRole('button', { name: 'Accéder à mon dossier' }));
  expect(screen.getByText('Ce SIREN n’est pas valide (9 chiffres).')).toBeVisible();
  expect(screen.getByText('Le code comporte 4 lettres, sans I ni O.')).toBeVisible();
});
it('opens the plan from the QR code of its letter, the identifier filled in and the code alone to type (30/12/2026)', async () => {
  open('/demo/echeancier');
  await first('SIREN');
  expect(boxes('SIREN')).toBe('732829320');
  expect(boxes('Code d’accès')).toBe('');
  await userEvent.type(await first('Code d’accès'), 'kxpm');
  await userEvent.click(screen.getByRole('button', { name: 'Accéder à mon dossier' }));
  expect(await screen.findByText('Aucun échéancier')).toBeVisible();
});
it('pre-fills the identifier from an opaque link, never the code', async () => {
  open('/demo');
  await first('SIREN');
  expect(boxes('SIREN')).toBe('732829320');
  expect(boxes('Code d’accès')).toBe('');
});
it('takes only digits in the SIREN boxes and only letters in the code boxes', async () => {
  open();
  await userEvent.type(await first('SIREN'), '7a3 2-8');
  expect(boxes('SIREN')).toBe('7328');
  await userEvent.keyboard('{Backspace}{Backspace}');
  expect(boxes('SIREN')).toBe('73');
  await userEvent.type(await first('Code d’accès'), '1k2x?pm');
  expect(boxes('Code d’accès')).toBe('KXPM');
  expect(screen.getAllByLabelText(/^SIREN, chiffre \d sur 9$/u)).toHaveLength(9);
  expect(within(screen.getByRole('group', { name: 'Code d’accès' })).getAllByRole('textbox', { name: /^Lettre \d sur 4$/u })).toHaveLength(4);
});
it('opens the file of an individual: one box per character, « LGR-20 » and « - » filled in advance', async () => {
  open();
  await userEvent.click(await screen.findByRole('radio', { name: /Un particulier/u }));
  const row = screen.getByRole('group', { name: 'Référence du dossier' });
  // L, G, R, -, 2, 0 then 2 boxes, -, 5 boxes: only the 7 digits are typed (30/12/2026).
  expect([...row.querySelectorAll('[aria-hidden] span')].map((box) => box.textContent).join('')).toBe('LGR-20-');
  expect(screen.getAllByLabelText(/^Référence du dossier, chiffre \d sur 7$/u)).toHaveLength(7);
  await userEvent.type(await first('Référence du dossier'), '2a 6-x00220');
  expect(boxes('Référence du dossier')).toBe('2600220');
  await userEvent.type(await first('Code d’accès'), 'brtv');
  await userEvent.click(screen.getByRole('button', { name: 'Accéder à mon dossier' }));
  expect(await screen.findByRole('heading', { name: /^Bonjour/u })).toBeVisible();
  expect(window.location.href).not.toMatch(/BRTV|LGR/);
});
it('asks who signs in, a company being chosen first', async () => {
  open();
  const group = await screen.findByRole('radiogroup', { name: 'Vous êtes' });
  expect(within(group).getByRole('radio', { name: /Une entreprise/u })).toBeChecked();
  await userEvent.click(within(group).getByRole('radio', { name: /Un particulier/u }));
  expect(within(group).getByRole('radio', { name: /Un particulier/u })).toBeChecked();
  expect(await first('Référence du dossier')).toBeVisible();
  await userEvent.click(within(group).getByRole('radio', { name: /Une entreprise/u }));
  expect(await first('SIREN')).toBeVisible();
});
it('keeps the page short (28/12/2026): one sentence under the title, one button, the two ways without the code as links', async () => {
  open();
  expect(await screen.findByRole('heading', { level: 1, name: 'Accéder à mon dossier' })).toBeVisible();
  expect(screen.getByText('Avec l’identifiant et le code reçus')).toBeVisible();
  expect(document.body.textContent).not.toMatch(/Vous les trouvez dans le courrier|Aucun compte à créer|avec votre SIREN|avec votre référence/u);
  // The two choices carry their name alone.
  expect(screen.getByRole('radio', { name: 'Une entreprise' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Un particulier' })).not.toBeChecked();
  const form = screen.getByRole('heading', { level: 1 }).closest('form')!;
  expect(
    within(form)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual(['Accéder à mon dossier', 'Recevoir mon code par SMS']);
  expect(within(form).getByRole('link', { name: 'Je n’ai pas mon code : payer ou écrire au cabinet' })).toHaveAttribute('href', '/acces-limite');
  // The same frame as the two other portals (02/01/2027): what the space offers, and the way for a creditor.
  for (const service of ['Échanger avec le cabinet', 'Demander un échéancier', 'Payer par virement ou par chèque'])
    expect(screen.getByText(service)).toBeInTheDocument();
  expect(within(form).getByRole('link', { name: 'Aller sur partenaires.legarec.fr' })).toHaveAttribute('href', 'https://partenaires.legarec.fr');
  // The telephone number stays in the header and the footer of the page.
  expect(within(form).queryByRole('link', { name: /01 87 88 02 98/u })).toBeNull();
});
it('takes a whole reference pasted into its 7 boxes', async () => {
  open();
  await userEvent.click(await screen.findByRole('radio', { name: /Un particulier/u }));
  await userEvent.click(await first('Référence du dossier'));
  await userEvent.paste('lgr-2026-00181');
  expect(boxes('Référence du dossier')).toBe('2600181');
  // Without its « LGR- » too: the « 20 » printed is not taken for the year.
  await userEvent.click(await first('Référence du dossier'));
  await userEvent.paste('2026-00182');
  expect(boxes('Référence du dossier')).toBe('2600182');
});
it('locks after 5 failures, blocks after 10', async () => {
  const codes: string[] = [];
  for (let index = 0; index < 11; index += 1) codes.push(((await (await access('732829320', 'ZZZZ')).json()) as { code: string }).code);
  expect(codes.slice(0, 4)).toEqual(['INVALID', 'INVALID', 'INVALID', 'INVALID']);
  expect(codes[4]).toBe('LOCKED');
  expect(codes.at(-1)).toBe('BLOCKED');
  expect(((await (await access('732829320', 'KXPM')).json()) as { code: string }).code).toBe('BLOCKED');
});
it('shows the same answer for an unknown debtor and a wrong code', async () => {
  const unknown = await (await access('552081317', 'KXPM')).json();
  const wrong = await (await access('732829320', 'ZZZZ')).json();
  expect(unknown).toEqual(wrong);
});
it('stops a sweep over many debtors from one address', async () => {
  const codes: number[] = [];
  for (let index = 0; index < 22; index += 1) codes.push((await access(`LGR-2026-${String(10000 + index)}`, 'ZZZZ', 'REFERENCE')).status);
  expect(codes[0]).toBe(401);
  expect(codes.at(-1)).toBe(429);
});
it('sends the code by SMS after confirmation, with a limit', async () => {
  open();
  await userEvent.type(await first('SIREN'), '732829320');
  await userEvent.click(screen.getByRole('button', { name: 'Recevoir mon code par SMS' }));
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer le SMS' }));
  expect(await screen.findByText(/Si votre dossier a un numéro de mobile confirmé/)).toBeVisible();
  expect(document.body.textContent).not.toMatch(/06 ••/);
  const unknown = await (await call('/code-by-sms', { kind: 'SIREN', value: '552081317' })).json();
  expect(unknown).toEqual({ requested: true });
  for (let index = 0; index < 2; index += 1) await call('/code-by-sms', { kind: 'SIREN', value: '732829320' });
  expect((await call('/code-by-sms', { kind: 'SIREN', value: '732829320' })).status).toBe(429);
});
it('reveals nothing about the debt in the limited access', async () => {
  open('/acces-limite');
  expect(await screen.findByText('[IBAN DU COMPTE DÉDIÉ]')).toBeVisible();
  expect(document.body.textContent).not.toMatch(/Énergies Rhône|agissant pour le compte|5 320|Durand|LGR-2026/);
  await userEvent.type(screen.getByLabelText('Votre nom'), 'Test');
  await userEvent.type(screen.getByLabelText('Votre message'), 'Bonjour');
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer le message' }));
  expect(await screen.findByText(/Message reçu par Legarec/)).toBeVisible();
  expect(unverified).toEqual([expect.objectContaining({ verified: false, text: 'Bonjour' })]);
});
it('isolates each debtor', async () => {
  openSession('meunier');
  expect((await call('/cases/c1')).status).toBe(404);
  expect((await call('/cases/c1/messages')).status).toBe(404);
  expect((await call('/cases/c1/requests', { kind: 'CALLBACK', phone: '0612345678', slot: 'MORNING' })).status).toBe(404);
  openSession(null);
  expect((await call('/cases/c1')).status).toBe(401);
});
it('never adds the 40 € indemnity for an individual and offers no online payment', async () => {
  open('/espace', 'meunier');
  await screen.findByText('Solde restant à régler');
  expect(screen.queryByText(/Indemnité forfaitaire/)).toBeNull();
  expect(document.body.textContent).not.toMatch(/carte bancaire|SEPA|PCI/i);
});
it('shows the transfer and cheque instructions, without any payment form', async () => {
  open('/espace/payer', 'durand');
  expect(await screen.findByText('[IBAN DU COMPTE DÉDIÉ]')).toBeVisible();
  await userEvent.click(screen.getByRole('tab', { name: 'Chèque' }));
  expect(screen.getByText('[ORDRE DES CHÈQUES]')).toBeVisible();
  expect(document.querySelectorAll('main input, main form')).toHaveLength(0);
});
it('offers the RIB in PDF once the bank details are typed, and says when it is still being prepared (question 273)', async () => {
  const first = open('/acces-limite');
  expect(await screen.findByRole('button', { name: 'Télécharger le RIB (PDF)' })).toBeDisabled();
  first.unmount();
  expect((await fetch('/api/debtor/limited/rib/file')).status).toBe(409);
  server.use(
    http.get('/api/debtor/limited/payment', () =>
      HttpResponse.json({
        beneficiary: 'LEGAREC – compte dédié',
        iban: 'FR7630006000011234567890189',
        bic: 'AGRIFRPP',
        reference: null,
        chequeOrder: 'LEGAREC',
        chequeAddress: '10 rue de la Paix, 75002 Paris',
      }),
    ),
    http.get('/api/debtor/limited/rib/file', () => HttpResponse.json({ code: 'NOT_READY' }, { status: 409 })),
  );
  try {
    open('/acces-limite');
    await screen.findByText('FR76 3000 6000 0112 3456 7890 189');
    const ready = screen.getByRole('button', { name: 'Télécharger le RIB (PDF)' });
    expect(ready).toBeEnabled();
    await userEvent.click(ready);
    expect(await screen.findByText(/Le RIB est en cours de préparation/u)).toBeVisible();
  } finally {
    server.resetHandlers();
  }
});
/** Bank details of the firm once typed in Paramètres › Cabinet: an IBAN with a valid key, not the account of the firm. */
const TYPED = { beneficiary: 'LEGAREC – compte dédié', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' };
it('draws in « Virement » the transfer QR code of the balance, once the bank details are typed (07/12/2026)', async () => {
  openSession('durand');
  const seeded = (await (await call('/cases/c1')).json()) as DebtorCase;
  server.use(http.get('/api/debtor/cases/c1', () => HttpResponse.json({ ...seeded, payment: { ...seeded.payment, ...TYPED } })));
  try {
    open('/espace/payer', 'durand');
    const qr = await screen.findByRole('img', { name: /^QR code de virement : 5\s320\.00\s€ à LEGAREC – compte dédié, référence LGR-2026-00181$/u });
    // What a banking app reads: the account of the firm, the balance and the reference of the case, nothing else.
    const epc = ['BCD', '002', '1', 'SCT', 'AGRIFRPP', 'LEGAREC – compte dédié', 'FR7630006000011234567890189', 'EUR5320.00', '', '', 'LGR-2026-00181'];
    const drawn = decodeURIComponent(qr.getAttribute('src')!.replace(/^data:image\/svg\+xml;charset=utf-8,/u, ''));
    expect(drawn).toBe(await QRCode.toString(epc.join('\n'), { type: 'svg', errorCorrectionLevel: 'M', margin: 2 }));
    expect(screen.getByText(/^Scannez ce code avec l’application de votre banque/u)).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Chèque' }));
    expect(screen.queryByRole('img', { name: /QR code/u })).toBeNull();
  } finally {
    server.resetHandlers();
  }
});
it('draws no transfer QR code while a bank detail is between brackets, nor in the limited access (07/12/2026)', async () => {
  const first = open('/espace/payer', 'durand');
  expect(await screen.findByText('[IBAN DU COMPTE DÉDIÉ]')).toBeVisible();
  expect(screen.queryByRole('img', { name: /QR code/u })).toBeNull();
  // Nothing to copy either while the IBAN is between brackets (28/12/2026); the reference of the case is.
  expect(screen.getByRole('button', { name: 'Copier l’IBAN' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Copier la référence' })).toBeEnabled();
  first.unmount();
  // Without the code, neither the amount nor the case is known: the details only, as written on the letter.
  const limited: PaymentInfo = { ...TYPED, reference: null, chequeOrder: 'LEGAREC', chequeAddress: '10 rue de la Paix, 75002 Paris' };
  server.use(http.get('/api/debtor/limited/payment', () => HttpResponse.json(limited)));
  try {
    open('/acces-limite');
    expect(await screen.findByText('FR76 3000 6000 0112 3456 7890 189')).toBeVisible();
    expect(screen.queryByRole('img', { name: /QR code/u })).toBeNull();
    expect(screen.getByRole('button', { name: 'Copier l’IBAN' })).toBeEnabled();
    expect(document.body.textContent).not.toMatch(/Scannez/u);
  } finally {
    server.resetHandlers();
  }
});
it('sends a message with an acknowledgment, as plain text', async () => {
  open('/espace/messages', 'durand');
  await userEvent.type(await screen.findByLabelText('Votre message'), '<b>Bonjour</b>');
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer le message' }));
  expect(await screen.findByText('Reçu par Legarec à l’instant')).toBeVisible();
  expect(screen.getByText('<b>Bonjour</b>')).toBeVisible();
});
it('sends a guided request as a structured message', async () => {
  open('/espace/demandes', 'durand');
  await userEvent.click(await screen.findByRole('radio', { name: /6 mois/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer ma demande d’échéancier' }));
  expect((await inDialog()).getByText(/6 mensualités de/)).toBeVisible();
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer ma demande' }));
  expect(await screen.findByText(/en attente de validation/)).toBeVisible();
  await waitFor(async () => expect(await (await call('/cases/c1/messages')).text()).toContain('Demande d’échéancier'));
});
it('asks to be called back at a number of France, and reports a payment typed in French (17/12/2026)', async () => {
  open('/espace/demandes', 'durand');
  await userEvent.click(await screen.findByRole('tab', { name: 'Signaler un paiement' }));
  const amount = screen.getByRole('textbox', { name: 'Montant (€)' });
  await userEvent.type(amount, '1250,5');
  expect(amount).toHaveValue('1\u202f250.5');
  await userEvent.click(screen.getByRole('tab', { name: 'Être rappelé' }));
  // The contract takes a number of France: a plain phone field, no country to pick, written as the firm writes it.
  expect(screen.queryByRole('button', { name: /^France/ })).toBeNull();
  const phone = screen.getByRole('textbox', { name: 'Votre numéro' });
  await userEvent.type(phone, '0612345678');
  await userEvent.tab();
  expect(phone).toHaveValue('06 12 34 56 78');
  await userEvent.click(screen.getByRole('button', { name: 'Demander à être rappelé' }));
  const dialog = await inDialog();
  expect(dialog.getByText('06 12 34 56 78')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Envoyer ma demande' }));
  await waitFor(async () => expect(await (await call('/cases/c1/messages')).text()).toContain('Demande de rappel'));
});
it('switches between the files of a debtor and shows the plan', async () => {
  open('/espace/echeancier', 'durand');
  expect(await screen.findByText('Aucun échéancier')).toBeVisible();
  await userEvent.click(screen.getByRole('tab', { name: /LGR-2026-00204/ }));
  expect(await screen.findByText('2/3')).toBeVisible();
  expect(screen.getByText('À payer')).toBeVisible();
});
it('signs the proposed plan with a one-time code, its name and a confirmation, as it was shown (question 449)', async () => {
  open('/espace/echeancier', 'meunier');
  expect(await screen.findByRole('heading', { name: 'Échéancier proposé' })).toBeVisible();
  expect(screen.getByText(/régler 840\.00 € en 3 mensualités/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Accepter cet échéancier' })).toBeNull();
  // No code yet: nothing to sign.
  expect(screen.getByRole('button', { name: 'Signer l’échéancier' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Recevoir un code' }));
  expect(await screen.findByText('Code envoyé au 06 •• •• •• 42. Il est valable 10 minutes.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Signer l’échéancier' }));
  expect(screen.getByText('Saisissez le nom et le prénom du signataire.')).toBeVisible();
  expect(screen.getByText('Saisissez les 6 chiffres du code reçu.')).toBeVisible();
  await userEvent.type(screen.getByRole('textbox', { name: /Nom et prénom du signataire/ }), 'Paul Meunier');
  await userEvent.click(await first('Code reçu'));
  await userEvent.keyboard('654321');
  await userEvent.click(screen.getByRole('button', { name: 'Signer l’échéancier' }));
  let dialog = await inDialog();
  await userEvent.click(dialog.getByRole('checkbox', { name: /J’ai lu l’échéancier/ }));
  await userEvent.click(dialog.getByRole('button', { name: 'Signer l’échéancier' }));
  expect(await screen.findByText('Code incorrect. Il vous reste 9 essais.')).toBeVisible();
  // A paste replaces the six boxes.
  await userEvent.click(await first('Code reçu'));
  await userEvent.paste('123 456');
  expect(boxes('Code reçu')).toBe('123456');
  await userEvent.click(screen.getByRole('button', { name: 'Signer l’échéancier' }));
  dialog = await inDialog();
  expect(dialog.getByText('LGR-2026-00220')).toBeVisible();
  expect(dialog.getByText('Paul Meunier')).toBeVisible();
  expect(dialog.getByText('Virement')).toBeVisible();
  // Nothing is signed before the box is ticked.
  expect(dialog.getByRole('button', { name: 'Signer l’échéancier' })).toBeDisabled();
  await userEvent.click(dialog.getByRole('checkbox', { name: /J’ai lu l’échéancier/ }));
  await userEvent.click(dialog.getByRole('button', { name: 'Signer l’échéancier' }));
  expect(await screen.findByText(/Échéancier signé le .* par Paul Meunier\./)).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Mes mensualités' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Télécharger l’échéancier signé (PDF)' })).toBeEnabled();
  // Signed once; the former acceptance is gone.
  expect(
    (await call('/cases/c3/plan/signature', { code: '123456', signerName: 'Paul Meunier', fingerprint: 'a'.repeat(64), total: 84000, months: 3 })).status,
  ).toBe(404);
  expect((await call('/cases/c3/plan/acceptance', { fingerprint: 'a'.repeat(64), total: 84000, months: 3 })).status).toBe(410);
});
it('refuses a plan signed otherwise than shown, and gives its files to its debtor only', async () => {
  openSession('meunier');
  expect((await call('/cases/c3/plan/signature-code', { channel: 'EMAIL' })).status).toBe(200);
  expect(
    (await call('/cases/c3/plan/signature', { code: '123456', signerName: 'Paul Meunier', fingerprint: 'a'.repeat(64), total: 84000, months: 3 })).status,
  ).toBe(409);
  expect((await call('/cases/c3/plan/file')).headers.get('content-disposition')).toBe('attachment; filename="echeancier.pdf"');
  expect((await call('/cases/c3/plan/signed-file')).status).toBe(404);
  expect((await call('/cases/c2/plan/file')).status).toBe(404);
  openSession('durand');
  expect((await call('/cases/c1/receipts/q1/file')).status).toBe(200);
  expect((await call('/cases/c3/plan/file')).status).toBe(404);
  expect((await call('/cases/c3/plan/signature-code', { channel: 'SMS' })).status).toBe(404);
});
/** The file is read in its window first (02/01/2027): « Télécharger » there saves it, then the window is closed. */
const keepFile = async () => {
  const preview = within(await screen.findByRole('dialog'));
  await userEvent.click(preview.getByRole('button', { name: 'Télécharger' }));
  await userEvent.click(preview.getByRole('button', { name: 'Fermer' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
};
it('downloads the PDF of a plan and of a receipt', async () => {
  const saved: string[] = [];
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    saved.push(this.download);
  };
  URL.createObjectURL = () => 'blob:demo';
  URL.revokeObjectURL = () => undefined;
  try {
    open('/espace/echeancier', 'durand');
    await userEvent.click(await screen.findByRole('tab', { name: /LGR-2026-00204/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Télécharger l’échéancier (PDF)' }));
    await keepFile();
    await userEvent.click(screen.getByRole('button', { name: /Quittance de/ }));
    await keepFile();
    await waitFor(() => expect(saved).toEqual(['echeancier.pdf', 'quittance.pdf']));
  } finally {
    HTMLAnchorElement.prototype.click = click;
  }
});
it('reads the plan and a receipt on the spot (11/12/2026)', async () => {
  open('/espace/echeancier', 'durand');
  await userEvent.click(await screen.findByRole('tab', { name: /LGR-2026-00204/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Voir : l’échéancier' }));
  expect(await screen.findByRole('region', { name: 'l’échéancier' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Fermer : l’échéancier' }));
  expect(screen.queryByRole('region', { name: 'l’échéancier' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /^Voir : la quittance de/ }));
  expect(await screen.findByRole('region', { name: /^la quittance de/ })).toBeVisible();
});
it('downloads the copy of an invoice under its number, and says when there is none yet (question 271)', async () => {
  const saved: string[] = [];
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    saved.push(this.download);
  };
  URL.createObjectURL = () => 'blob:demo';
  URL.revokeObjectURL = () => undefined;
  try {
    open('/espace', 'durand');
    await userEvent.click(await screen.findByRole('button', { name: 'Télécharger la facture F-2026-0902' }));
    await keepFile();
    await waitFor(() => expect(saved).toEqual(['facture-F-2026-0902.pdf']));
    await userEvent.click(screen.getByRole('button', { name: 'Télécharger la facture F-2026-0927' }));
    expect(await screen.findByText(/La copie de cette facture n’est pas encore disponible/)).toBeVisible();
    expect(saved).toHaveLength(1);
    openSession('meunier');
    expect((await call('/cases/c1/invoices/i1/file')).status).toBe(404);
  } finally {
    HTMLAnchorElement.prototype.click = click;
  }
});
it('keeps the invoice numbers from the click-to-call extension of the firm, read as they are written (14/12/2026)', async () => {
  open('/espace', 'durand');
  const list = within((await screen.findByRole('heading', { name: 'Factures concernées' })).closest('section')!);
  for (const number of ['F-2026-0902', 'F-2026-0927']) {
    const code = await list.findByText(number);
    expect(code.tagName).toBe('CODE');
    expect(code).toHaveAttribute('role', 'none');
  }
  expect(clickToCallNumbers(list.getByRole('list'))).toEqual([]);
});
it('shows nothing more of a debtor once another tab has changed the session', async () => {
  open('/espace', 'durand');
  expect(await screen.findByRole('heading', { name: 'Bonjour Monsieur Durand' })).toBeVisible();
  const other = new BroadcastChannel('legarec-session');
  try {
    openSession('meunier');
    other.postMessage(null);
    expect(await screen.findByRole('heading', { name: 'Bonjour Paul Meunier' })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/Durand/u);
  } finally {
    other.close();
  }
});
it('goes back to the access page once another tab has closed the session', async () => {
  open('/espace', 'durand');
  expect(await screen.findByRole('heading', { name: 'Bonjour Monsieur Durand' })).toBeVisible();
  const other = new BroadcastChannel('legarec-session');
  try {
    openSession(null);
    other.postMessage(null);
    expect(await screen.findByRole('button', { name: 'Accéder à mon dossier' })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/Durand/u);
  } finally {
    other.close();
  }
});
it('asks the API again for an exit it did not receive before showing anyone', async () => {
  const before = open('/espace', 'durand');
  expect(await screen.findByRole('heading', { name: 'Bonjour Monsieur Durand' })).toBeVisible();
  let exits = 0;
  server.use(
    http.post('/api/debtor/logout', () => {
      exits += 1;
      if (exits === 1) return HttpResponse.json({ code: 'UNAVAILABLE' }, { status: 502 });
      openSession(null);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  try {
    await userEvent.click(screen.getByRole('button', { name: 'Quitter' }));
    await userEvent.click(within(await screen.findByRole('alertdialog', { name: 'Quitter votre espace ?' })).getByRole('button', { name: 'Quitter' }));
    expect(await screen.findByRole('button', { name: 'Accéder à mon dossier' })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/Durand/u);
    // Opened again in this browser, the cookie still open: the session is closed before anyone is shown.
    before.unmount();
    render(
      <MemoryRouter initialEntries={['/espace']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('button', { name: 'Accéder à mon dossier' })).toBeVisible();
    expect(exits).toBe(2);
    expect(document.body.textContent).not.toMatch(/Durand/u);
  } finally {
    server.resetHandlers();
  }
});
it('opens on the figures the API gives: the latest payments with their receipt, the plan and the service of the cabinet (11/12/2026)', async () => {
  open('/espace', 'durand');
  const payments = await screen.findByRole('region', { name: 'Derniers paiements reçus' });
  expect(within(payments).getAllByRole('button', { name: /^Télécharger la quittance du paiement du / }).length).toBeGreaterThan(0);
  const service = screen.getByRole('region', { name: 'Votre interlocuteur' });
  expect(within(service).getByText('Lundi au vendredi, 9 h – 19 h')).toBeVisible();
  expect(within(service).getByRole('link', { name: /01 87 88 02 98/ })).toBeVisible();
});
it('points to the plan proposed from the first page', async () => {
  open('/espace', 'meunier');
  expect(await screen.findByText('Un échéancier vous est proposé : lisez-le et signez-le en ligne.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Voir l’échéancier proposé' })).toHaveAttribute('href', '/espace/echeancier');
});
it('advises on the address typed in the limited access (19/12/2026)', async () => {
  open('/acces-limite');
  await userEvent.type(await screen.findByLabelText(/Votre e-mail/u), 'marie@orange.fra');
  await userEvent.tab();
  await userEvent.click(await screen.findByRole('button', { name: 'Corriger en marie@orange.fr' }));
  expect(screen.getByLabelText(/Votre e-mail/u)).toHaveValue('marie@orange.fr');
});
it('counts the unread messages in the pill of the espace, on the tab and on the first page (28/12/2026)', async () => {
  open('/espace', 'durand');
  const tab = await screen.findByRole('link', { name: /^Messages\s?1\s?non lu$/u });
  expect(tab.querySelector('[data-tone]')).toHaveAttribute('data-tone', 'new');
  const card = within(screen.getByRole('region', { name: 'Dernier message du cabinet' }));
  expect(card.getByText('1').closest('[data-tone]')).toHaveAttribute('data-tone', 'new');
});
it('titles each page of the space as its tab, the greeting on the first one only (28/12/2026)', async () => {
  const first = open('/espace/payer', 'durand');
  expect(await screen.findByRole('heading', { level: 1, name: 'Payer' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: /^Bonjour/u })).toBeNull();
  // Several cases: the open tab names the case and its creditor, no line says it twice.
  expect(screen.getByRole('tab', { name: /LGR-2026-00181/u })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByText(/^Dossier LGR-2026-00181/u)).toBeNull();
  await userEvent.click(screen.getByRole('link', { name: 'Accueil' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Bonjour Monsieur Durand' })).toBeVisible();
  first.unmount();
  // One case: no tab, its reference and its creditor under the title.
  open('/espace/messages', 'meunier');
  expect(await screen.findByRole('heading', { level: 1, name: 'Messages' })).toBeVisible();
  expect(screen.queryByRole('tablist', { name: 'Vos dossiers' })).toBeNull();
  expect(screen.getByText(/^Dossier LGR-2026-00220/u)).toBeVisible();
});
it('writes each invoice on three lines: its number and its amount, its due date, its reference whole (28/12/2026)', async () => {
  open('/espace', 'durand');
  const list = within((await screen.findByRole('heading', { name: 'Factures concernées' })).closest('section')!);
  const rows = list.getAllByRole('listitem').map((row) => row.textContent?.replace(/\s+/gu, ' '));
  expect(rows[0]).toMatch(/^F-2026-0902 · 3 120 €Échue le 31\/10\/2026Réf\. facture LGR-7KQ2-MZ9P/u);
});
