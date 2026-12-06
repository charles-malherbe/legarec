import { letterAmount, letterTotals, letterSchedule, type LetterRecipient } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { call, mockApi, openAs } from '../../testing';

mockApi();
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
  // Before the first letter, the friendly reminder leaves by registered letter only (question 83).
  await userEvent.selectOptions(screen.getByLabelText('Envoi'), 'Lettre recommandée avec AR (MySendingBox)');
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
  const { items } = (await (await call('hb', '/documents')).json()) as { items: { id: string }[] };
  expect(items.map((item) => item.id)).toEqual(['d5']);
  // As the API: a document of a case one cannot read is not there for whoever asks (row security).
  expect((await call('hb', '/documents/d2/send', {})).status).toBe(404);
  const options = { table: true, pay: true, indemnity: false };
  const letter = { template: 'FRIENDLY', caseIds: ['demo'], filters: null, expected: 1, channel: 'LETTER', delay: 8, months: 4, options };
  expect((await call('ad', '/documents/compose', letter)).status).toBe(403);
  expect((await call('dev', '/documents')).status).toBe(403);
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
  await userEvent.click(await screen.findByRole('button', { name: 'Original avec code' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Télécharger l’original avec le code d’accès ?' });
  expect(within(dialog).getByText('Mise en demeure – Charpentes Bellet.pdf')).toBeVisible();
});
it('never shows the original to the manager (question 118)', async () => {
  openAs('cl', '/documents');
  await within(await screen.findByRole('region', { name: 'Liste des documents' })).findAllByText('Mise en demeure – Charpentes Bellet.pdf');
  expect(screen.queryByRole('button', { name: 'Original avec code' })).toBeNull();
});
