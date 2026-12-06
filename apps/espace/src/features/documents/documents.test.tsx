import { letterAmount, letterTotals, letterSchedule, type LetterRecipient } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { call, mockApi, openAs } from '../../testing';

const server = mockApi();
// jsdom draws nothing: « Retour à la liste » scrolls nowhere.
Element.prototype.scrollIntoView = vi.fn();
const inDialog = async () => within(await screen.findByRole('alertdialog'));

it('never adds the 40 € indemnity for an individual', () => {
  const recipient = { isIndividual: false, interest: 100, invoices: [{ amount: 1000 }, { amount: 2000 }] } as LetterRecipient;
  expect(letterTotals(recipient, true)).toEqual({ principal: 3000, interest: 100, indemnity: 8000, total: 11100 });
  expect(letterTotals({ ...recipient, isIndividual: true }, true).indemnity).toBe(0);
  expect(letterSchedule(100033, 4).reduce((sum, item) => sum + item.amount, 0)).toBe(100033);
});
it('confirms the very amount of the letter', async () => {
  const recipient = { isIndividual: false, interest: 100, invoices: [{ amount: 1000 }] } as LetterRecipient;
  expect(letterAmount('FORMAL_NOTICE', recipient, true)).toBe(5100);
  expect(letterAmount('FIRM', recipient, true)).toBe(5000);
  for (const template of ['FRIENDLY', 'PAYMENT_PLAN', 'CLEARANCE'] as const) expect(letterAmount(template, recipient, true)).toBe(1000);
  openAs('cl', '/documents/rediger');
  await userEvent.click(await screen.findByRole('radio', { name: /Relance amiable/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Générer et envoyer' }));
  expect((await inDialog()).getByText(/^48.200.€$/)).toBeVisible();
});
it('keeps the 40 € option of a batch whatever the example shown', async () => {
  openAs('cl', '/documents/rediger');
  await userEvent.click(await screen.findByRole('tab', { name: 'Envoi groupé' }));
  for (let index = 0; index < 4; index += 1) await userEvent.click(screen.getByRole('button', { name: 'Destinataire suivant' }));
  expect(screen.getByText('Exemple 5 sur 5')).toBeVisible();
  expect(screen.getByRole('switch', { name: /indemnité/ })).toBeChecked();
  expect(screen.queryByRole('button', { name: 'Enregistrer le brouillon' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /Générer et envoyer/ }));
  expect((await inDialog()).getByText('Oui, professionnels seulement')).toBeVisible();
});
it('never sends a clearance certificate for an unpaid case', async () => {
  openAs('cl', '/documents/rediger');
  await userEvent.click(await screen.findByRole('radio', { name: /Attestation de solde/ }));
  expect(screen.getByText(/n’est pas soldé/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeDisabled();
  expect((await call('cl', '/documents/compose', { caseIds: ['demo'], template: 'CLEARANCE' })).status).toBe(422);
});
it('confirms a registered letter and recalls the first letter', async () => {
  openAs('cl', '/documents/rediger');
  expect(await screen.findByText('LR-2026-0142')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Générer et envoyer' }));
  const dialog = await inDialog();
  expect(dialog.getByText(/ne peut plus être annulée/)).toBeVisible();
  expect(dialog.queryByText(/refacturable/)).toBeNull();
  await userEvent.click(dialog.getByRole('button', { name: 'Envoyer' }));
  expect(await screen.findByText('Document généré et envoyé à Bâtiplus SAS.')).toBeVisible();
});
it('blocks a reminder without a first letter and hides the indemnity for an individual', async () => {
  openAs('cl', '/documents/rediger');
  await userEvent.click(await screen.findByRole('button', { name: /Paul MEUNIER/ }));
  expect(screen.getByText(/Aucun premier courrier/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeDisabled();
  expect(screen.queryByRole('switch', { name: /indemnité/ })).toBeNull();
  await userEvent.click(screen.getByRole('radio', { name: /Relance amiable/ }));
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeEnabled();
});
it('keeps the access code and bank details as placeholders', async () => {
  openAs('cl', '/documents/rediger');
  await screen.findByText('LR-2026-0142');
  expect(document.body.textContent).toContain('[IBAN DU COMPTE DÉDIÉ]');
  expect(document.body.textContent).not.toMatch(/KXPM|FR76/);
});
it('lists receipts and scopes documents by role', async () => {
  openAs('cl', '/documents');
  await userEvent.click(await screen.findByRole('button', { name: /^Quittances/ }));
  expect((await screen.findAllByText(/Quittance 12 500 €/))[0]).toBeVisible();
  const { items } = (await (await call('hb', '/documents/search', { query: '' })).json()) as { items: { id: string }[] };
  expect(items.map((item) => item.id)).toEqual(['d5']);
  // As the API: a document of a case one cannot read is not there for whoever asks (row security).
  expect((await call('hb', '/documents/d2/send', {})).status).toBe(404);
  const options = { table: true, pay: true, indemnity: false };
  const letter = { template: 'FRIENDLY', caseIds: ['demo'], filters: null, expected: 1, channel: 'LETTER', delay: 8, months: 4, options };
  expect((await call('ad', '/documents/compose', letter)).status).toBe(403);
  expect((await call('dev', '/documents/search', { query: '' })).status).toBe(403);
});

it('filters the documents by the active creditor of the menu alone (04/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await screen.findByRole('region', { name: 'Liste des documents' });
  expect(within(list).queryByRole('combobox', { name: /Créancier/u })).toBeNull();
});
it('says why « Envoyer » was refused, under the document (question 210)', async () => {
  openAs('cl', '/documents');
  await userEvent.click(await screen.findByRole('button', { name: /Mise en demeure – Charpentes Bellet/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer' }));
  expect(await screen.findByText('Le document n’est pas parti : le document n’est rattaché à aucun dossier : classez-le d’abord.')).toBeVisible();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
it('acts on several documents for the Director alone, sharing after a confirmation (06/12/2026)', async () => {
  openAs('ad', '/documents');
  const boxes = await within(await screen.findByRole('region', { name: 'Liste des documents' })).findAllByRole('checkbox', { name: /^Sélectionner / });
  await userEvent.click(boxes[0]!);
  await userEvent.click(boxes[1]!);
  const bar = screen.getByRole('region', { name: 'Actions groupées' });
  expect(within(bar).getByText('2 sélectionnés')).toBeVisible();
  await userEvent.click(within(bar).getByRole('button', { name: 'Partager au créancier' }));
  expect(await screen.findByRole('alertdialog', { name: 'Partager 2 documents au créancier ?' })).toBeVisible();
});
it('offers no group action to the manager (06/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await screen.findByRole('region', { name: 'Liste des documents' });
  await within(list).findAllByText('Mise en demeure – Charpentes Bellet.pdf');
  expect(within(list).queryAllByRole('checkbox')).toEqual([]);
});
it('opens the original of a letter with the access code for the Director alone, after a confirmation (question 118)', async () => {
  openAs('ad', '/documents');
  // The latest documents come first (06/12/2026): the formal notice is picked in the list.
  await userEvent.click(await screen.findByRole('button', { name: /Mise en demeure – Charpentes Bellet/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Original avec code' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Télécharger l’original avec le code d’accès ?' });
  expect(within(dialog).getByText('Mise en demeure – Charpentes Bellet.pdf')).toBeVisible();
});
it('never shows the original to the manager (question 118)', async () => {
  openAs('cl', '/documents');
  await within(await screen.findByRole('region', { name: 'Liste des documents' })).findAllByText('Mise en demeure – Charpentes Bellet.pdf');
  expect(screen.queryByRole('button', { name: 'Original avec code' })).toBeNull();
});

const listed = async () => within(await screen.findByRole('region', { name: 'Liste des documents' }));
const detail = (name: string) => screen.findByRole('heading', { level: 2, name });
it('searches by invoice number on the API, the words in the body and never in the address (06/12/2026)', async () => {
  const addresses: string[] = [];
  const seen = ({ request }: { request: Request }) => void addresses.push(request.url);
  server.events.on('request:start', seen);
  try {
    openAs('cl', '/documents');
    const list = await listed();
    await list.findAllByText('Mise en demeure – Charpentes Bellet.pdf');
    await userEvent.type(list.getByRole('searchbox'), 'F-2026-0745');
    // The three documents of the case of this invoice, the latest first.
    expect(await detail('Proposition d’échéancier – Bâtiplus SAS.docx')).toBeVisible();
    await waitFor(() => expect(list.queryAllByText('Mise en demeure – Charpentes Bellet.pdf')).toEqual([]));
    expect(list.getAllByText('F-2026-0712.pdf')).not.toEqual([]);
    expect(addresses.filter((address) => address.includes('/documents/search'))).not.toEqual([]);
    expect(addresses.filter((address) => address.includes('0745'))).toEqual([]);
  } finally {
    server.events.removeListener('request:start', seen);
  }
});
it('filters by « Statut », counts each category under it, and says when nothing is left (06/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  await list.findAllByText('Mise en demeure – Charpentes Bellet.pdf');
  await userEvent.selectOptions(list.getByRole('combobox', { name: 'Statut' }), 'TO_FILE');
  // The five documents to file, the latest first.
  expect(await detail('PV saisie-attribution – Transports Lemaire.pdf')).toBeVisible();
  const categories = screen.getByRole('navigation', { name: 'Catégories de documents' });
  expect(within(categories).getByRole('button', { name: /^Tous les documents/ })).toHaveTextContent(/^Tous les documents\s*5$/);
  expect(within(categories).getByRole('button', { name: /^Quittances/ })).toHaveTextContent(/^Quittances\s*0$/);
  await userEvent.selectOptions(list.getByRole('combobox', { name: 'Statut' }), 'BLOCKED');
  expect(await list.findByText('Aucun document pour ces filtres')).toBeVisible();
  await userEvent.click(list.getByRole('button', { name: 'Revenir à tous les documents' }));
  expect(await list.findAllByText('Mise en demeure – Charpentes Bellet.pdf')).not.toEqual([]);
  expect(list.getByRole('combobox', { name: 'Statut' })).toHaveValue('all');
});
it('sorts by name and shows the document picked while it is in the list, else the first one (06/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /Relance n°2 – Bâtiplus SAS/ }));
  expect(await detail('Relance n°2 – Bâtiplus SAS.pdf')).toBeVisible();
  await userEvent.selectOptions(list.getByRole('combobox', { name: 'Trier par' }), 'name');
  await waitFor(() => expect(list.getAllByRole('button', { name: /\.(pdf|docx)/ })[0]).toHaveAccessibleName(/Avis de virement 20-11-2026/));
  expect(await detail('Relance n°2 – Bâtiplus SAS.pdf')).toBeVisible();
  await userEvent.selectOptions(list.getByRole('combobox', { name: 'Statut' }), 'TO_FILE');
  expect(await detail('Échéancier 4 mois – SCI Les Tilleuls.pdf')).toBeVisible();
});
it('goes back from the detail to the document in the list (06/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /Relance n°2 – Bâtiplus SAS/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Retour à la liste' }));
  expect(list.getByRole('button', { name: /Relance n°2 – Bâtiplus SAS/ })).toHaveFocus();
});
it('answers one page at a time, and the last one for a page beyond it (06/12/2026)', async () => {
  const page = async (filters: string) =>
    (await (await call('cl', `/documents/search?${filters}`, { query: '' })).json()) as { items: { id: string }[]; found: number; page: number; total: number };
  expect(await page('page=9')).toMatchObject({ found: 11, page: 1, total: 3630 });
  expect((await page('category=RECEIPT')).items.map((item) => item.id)).toEqual(['d11']);
  expect((await page('state=SHARED&sort=name')).items.map((item) => item.id)).toEqual(['d11']);
  expect((await call('cl', '/documents/search?size=10', { query: '' })).status).toBe(422);
  expect((await call('cl', '/documents/search', { query: 'x'.repeat(201) })).status).toBe(422);
});
it('says the last sending of a document under « Suivi », and nothing before one (06/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /Quittance 12 500 €/ }));
  expect(await screen.findByText('Courrier simple · envoyé le 20/11/2026')).toBeVisible();
  await userEvent.click(list.getByRole('button', { name: /F-2026-0712/ }));
  await detail('F-2026-0712.pdf');
  expect(screen.queryByText('Suivi')).toBeNull();
});
it('has no axe violation, with its filters and the detail of a document (06/12/2026)', async () => {
  const { container } = openAs('ad', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /Mise en demeure – Charpentes Bellet/ }));
  await userEvent.click(screen.getByRole('button', { name: /^Historique/ }));
  await screen.findByRole('list', { name: 'Historique du document' });
  expect(await axeViolations(container)).toEqual([]);
});
