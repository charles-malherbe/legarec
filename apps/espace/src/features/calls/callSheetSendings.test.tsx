import { callDisputeRequest, type CallQualification } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { creditorFacts } from '../../mocks/routes/creditorFacts';
import { call, mockApi, openAs } from '../../testing';

vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
mockApi();
beforeEach(() => {
  resetCalls();
  resetCases();
});
afterEach(() => vi.restoreAllMocks());
const greyed = (name: RegExp) => {
  const box = screen.getByRole('checkbox', { name });
  expect(box).toBeDisabled();
  expect(box).not.toBeChecked();
};
const save = () => userEvent.keyboard('{Control>}{Enter}{/Control}');
const dispute = async () => {
  openAs('cl', '/appels');
  await screen.findByRole('heading', { name: "Qualifier l'appel" });
  await userEvent.keyboard('4');
  expect(await screen.findByText('Code 3CX : LITIGE')).toBeVisible();
};
/** The case of the call, as the simulated API holds it. */
const demo = async () =>
  (await (await call('cl', '/cases/demo')).json()) as {
    history: { title: string; detail: string }[];
    creditorRequests: { topic: string; text: string; state: string }[];
  };
const ASK = /^Demander l'avis du créancier dans son espace/u;

describe('the request to the creditor of the call sheet (07/12/2026)', () => {
  it('asks the creditor in its space with a dispute, after a confirmation that says how many accounts are told', async () => {
    await dispute();
    const box = screen.getByRole('checkbox', { name: ASK });
    expect(box).toBeEnabled();
    expect(box).toBeChecked();
    await save();
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText('Enregistrer la fiche et envoyer ?')).toBeVisible();
    expect(dialog.getByText('Demande d’avis dans l’espace créancier (1 compte actif, averti par e-mail)')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Enregistrer et envoyer' }));
    expect(await screen.findByText('Fiche enregistrée pour Bâtiplus SAS : litige.')).toBeVisible();
    // The request left: the sheet is not taken back.
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument();
    expect(callState.sheets.at(-1)).toMatchObject({ outcome: 'DISPUTE', dispute: { suspendReminders: true, askCreditor: true, accounts: 1 } });
    const after = await demo();
    expect(after.creditorRequests[0]).toMatchObject({
      topic: 'OTHER',
      text: 'Le débiteur a contesté la créance lors de notre appel (motif : marchandise ou prestation non conforme). Pouvez-vous nous donner votre avis, avec les pièces utiles ?',
      state: 'OPEN',
    });
    expect(after.history.slice(0, 2).map((entry) => [entry.title, entry.detail])).toEqual([
      ['Demande au créancier', 'Avis sur la contestation'],
      ['Passage en litige', 'Marchandise ou prestation non conforme'],
    ]);
  });

  it('greys the box when the space of the creditor has no active account, and the sheet is saved without it', async () => {
    vi.spyOn(creditorFacts, 'accountsOf').mockReturnValue(0);
    await dispute();
    greyed(ASK);
    expect(screen.getByText('Aucun compte actif dans l’espace de ce créancier : personne ne pourrait lire la demande.')).toBeVisible();
    await save();
    expect(await screen.findByText('Fiche enregistrée pour Bâtiplus SAS : litige.')).toBeVisible();
    expect(callState.sheets.at(-1)?.dispute).toEqual({ reason: 'Marchandise ou prestation non conforme', suspendReminders: true, askCreditor: false });
    expect((await demo()).creditorRequests).toEqual([]);
  });

  it('says why nothing was saved when the accounts changed since the queue was read, then asks with the new number', async () => {
    await dispute();
    vi.spyOn(creditorFacts, 'accountsOf').mockReturnValue(2);
    await save();
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Enregistrer et envoyer' }));
    expect(
      await screen.findByText(
        'La fiche n’a pas été enregistrée : le nombre de comptes de l’espace créancier a changé. Vos saisies sont conservées : vérifiez-les, puis enregistrez de nouveau.',
      ),
    ).toBeVisible();
    expect(callState.sheets).toHaveLength(0);
    // The queue read again, the confirmation says the new number.
    await save();
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText('Demande d’avis dans l’espace créancier (2 comptes actifs, avertis par e-mail)')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Enregistrer et envoyer' }));
    expect(await screen.findByText('Fiche enregistrée pour Bâtiplus SAS : litige.')).toBeVisible();
    expect(callState.sheets.at(-1)?.dispute).toMatchObject({ askCreditor: true, accounts: 2 });
  });

  it('sends the recap by e-mail after the confirmation, to the usable address of the case (07/12/2026)', async () => {
    await dispute();
    // A dispute that suspends the reminders suspends what would go to the debtor.
    greyed(/^Envoyer un récapitulatif de l’échange par e-mail/u);
    expect(screen.getByText('Les envois au débiteur sont suspendus par le litige.')).toBeVisible();
    await userEvent.keyboard('1');
    expect(await screen.findByText('Code 3CX : PROMESSE')).toBeVisible();
    const box = screen.getByRole('checkbox', { name: /^Envoyer l’e-mail de confirmation de promesse avec le lien de l’espace débiteur/u });
    expect(box).toBeEnabled();
    expect(box).not.toBeChecked();
    expect(screen.getByText('Depuis votre boîte e-mail, à compta@batiplus.example, après confirmation.')).toBeVisible();
    await userEvent.click(box);
    await save();
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText('E-mail de confirmation de promesse à compta@batiplus.example')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Enregistrer et envoyer' }));
    expect(await screen.findByText(/^Fiche enregistrée pour Bâtiplus SAS : promesse de paiement/u)).toBeVisible();
    expect(callState.sheets.at(-1)).toMatchObject({ outcome: 'PROMISE_TO_PAY', sendRecap: true, recapRecipient: 'compta@batiplus.example' });
    expect((await demo()).history.map((entry) => entry.title)).toContain('Récapitulatif d’appel envoyé');
  });

  it('greys the recap when nobody answered', async () => {
    openAs('cl', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    await userEvent.keyboard('7');
    expect(await screen.findByText('Code 3CX : NON_REPONSE')).toBeVisible();
    greyed(/^Envoyer un récapitulatif de l’échange par e-mail/u);
    expect(screen.getByText('Pas de récapitulatif quand personne n’a répondu.')).toBeVisible();
  });

  it('is refused by the simulations as by the API: the recap, a request without its number of accounts or with another one', async () => {
    const sheet: CallQualification = {
      outcome: 'DISPUTE',
      tcxCode: 'LITIGE',
      interlocutor: 'Julien FERRAND',
      notes: '',
      promise: null,
      alreadyPaid: null,
      dispute: { reason: 'Montant erroné', suspendReminders: true, askCreditor: true, accounts: 1 },
      absent: null,
      months: null,
      recall: null,
      announced: true,
      sendRecap: false,
    };
    const unnumbered = await call('cl', '/calls/demo/qualification', { ...sheet, dispute: { ...sheet.dispute!, accounts: undefined } });
    expect(unnumbered.status).toBe(422);
    expect(await unnumbered.json()).toMatchObject({ code: 'INVALID' });
    const changed = await call('cl', '/calls/demo/qualification', { ...sheet, dispute: { ...sheet.dispute!, accounts: 2 } });
    expect(changed.status).toBe(409);
    expect(await changed.json()).toEqual({ code: 'CHANGED' });
    expect((await call('cl', '/calls/demo/qualification', { ...sheet, sendRecap: true })).status).toBe(422);
    const recap = await call('cl', '/calls/demo/qualification', { ...sheet, sendRecap: true, recapRecipient: 'compta@batiplus.example' });
    expect(recap.status).toBe(409);
    expect(await recap.json()).toEqual({ code: 'CASE_DISPUTED' });
    const invalid = await call('cl', '/calls/demo/qualification', { ...sheet, sendRecap: true, recapRecipient: 'j.ferrand@batiplus.example' });
    expect(await invalid.json()).toEqual({ code: 'UNKNOWN_RECIPIENT' });
    expect(callState.sheets).toHaveLength(0);
    expect((await demo()).creditorRequests).toEqual([]);
    expect((await call('cl', '/calls/demo/qualification', sheet)).status).toBe(204);
    expect((await demo()).creditorRequests.map((item) => item.text)).toEqual([callDisputeRequest('Montant erroné')]);
  });
});
