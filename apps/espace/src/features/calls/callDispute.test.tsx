import { CALL_DISPUTE_REASONS, type CallQualification } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { call, mockApi, openAs } from '../../testing';

vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
mockApi();
beforeEach(() => {
  resetCalls();
  resetCases();
});
const save = () => userEvent.keyboard('{Control>}{Enter}{/Control}');
/** The case of the call, as the simulated API holds it. */
const demo = async () => (await (await call('cl', '/cases/demo')).json()) as { status: string; history: { title: string; detail: string }[] };
/** A sheet « Litige » without the request to the creditor, ticked by default (callSheetSendings.test.tsx): nothing leaves. */
const dispute = async () => {
  openAs('cl', '/appels');
  await screen.findByRole('heading', { name: "Qualifier l'appel" });
  await userEvent.keyboard('4');
  expect(await screen.findByText('Code 3CX : LITIGE')).toBeVisible();
  await userEvent.click(screen.getByRole('checkbox', { name: "Demander l'avis du créancier dans son espace" }));
};

describe('a dispute said on the phone', () => {
  it('puts the case in dispute with its reason when the reminders are suspended, and gives it back its status with « Annuler »', async () => {
    await dispute();
    const reason = screen.getByLabelText('Motif de la contestation');
    expect(
      within(reason)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([...CALL_DISPUTE_REASONS]);
    await userEvent.selectOptions(reason, 'Montant erroné');
    expect(screen.getByRole('checkbox', { name: "Suspendre les relances automatiques le temps de l'analyse" })).toBeChecked();
    expect(
      screen.getByText(/^relances suspendues · avis de Matériaux Delta à demander vous-même : « Demander au créancier » depuis la fiche du dossier\.$/u),
    ).toBeVisible();
    await save();
    expect(await screen.findByText('Fiche enregistrée pour Bâtiplus SAS : litige.')).toBeVisible();
    expect(callState.sheets.at(-1)?.dispute).toEqual({ reason: 'Montant erroné', suspendReminders: true, askCreditor: false });
    const disputed = await demo();
    expect(disputed.status).toBe('DISPUTE');
    expect(disputed.history[0]).toMatchObject({ title: 'Passage en litige', detail: 'Montant erroné' });
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByText('Code 3CX : LITIGE')).toBeVisible();
    await waitFor(async () => expect((await demo()).status).toBe('OVERDUE'));
    expect((await demo()).history.slice(0, 2).map((entry) => entry.title)).toEqual(['Passage en litige annulé', 'Passage en litige']);
  });

  it('notes the call alone when the reminders are not suspended: the next action no longer says they are', async () => {
    await dispute();
    await userEvent.click(screen.getByRole('checkbox', { name: "Suspendre les relances automatiques le temps de l'analyse" }));
    expect(screen.getByText(/^avis de Matériaux Delta à demander vous-même : « Demander au créancier » depuis la fiche du dossier\.$/u)).toBeVisible();
    expect(screen.queryByText(/relances suspendues/u)).not.toBeInTheDocument();
    await save();
    expect(await screen.findByText('Fiche enregistrée pour Bâtiplus SAS : litige.')).toBeVisible();
    expect(callState.sheets.at(-1)?.dispute).toMatchObject({ suspendReminders: false });
    const after = await demo();
    expect(after.status).toBe('OVERDUE');
    expect(after.history.map((entry) => entry.title)).not.toContain('Passage en litige');
  });

  it('is refused by the simulations, as by the API, with a reason out of the list', async () => {
    const sheet: CallQualification = {
      outcome: 'DISPUTE',
      tcxCode: 'LITIGE',
      interlocutor: 'Julien Ferrand',
      notes: '',
      promise: null,
      alreadyPaid: null,
      dispute: { reason: 'Montant erroné', suspendReminders: true, askCreditor: false },
      absent: null,
      months: null,
      recall: null,
      announced: true,
      sendRecap: false,
    };
    const refused = await call('cl', '/calls/demo/qualification', { ...sheet, dispute: { ...sheet.dispute, reason: 'Livraison incomplète' } });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ code: 'INVALID' });
    expect((await demo()).status).toBe('OVERDUE');
    // A case already in dispute keeps its status, and « Annuler » has nothing to give back.
    expect((await call('cl', '/calls/demo/qualification', sheet)).status).toBe(204);
    expect((await call('cl', '/calls/demo/qualification', sheet)).status).toBe(204);
    expect((await call('cl', '/calls/demo/qualification', undefined, 'DELETE')).status).toBe(204);
    expect((await demo()).status).toBe('DISPUTE');
  });
});
