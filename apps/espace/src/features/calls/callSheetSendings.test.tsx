import type { CallQualification } from '@legarec/contracts';
import { screen } from '@testing-library/react';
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
const greyed = (name: RegExp) => {
  const box = screen.getByRole('checkbox', { name });
  expect(box).toBeDisabled();
  expect(box).not.toBeChecked();
};
const save = () => userEvent.keyboard('{Control>}{Enter}{/Control}');

describe('the sendings of the call sheet that the API does not make yet', () => {
  it('saves a dispute, the request to the creditor greyed and never asked', async () => {
    openAs('cl', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    await userEvent.keyboard('4');
    expect(await screen.findByText('Code 3CX : LITIGE')).toBeVisible();
    greyed(/^Demander l'avis du créancier dans son espace/u);
    expect(screen.getByText('Bientôt disponible : en attendant, « Demander au créancier » depuis la fiche du dossier.')).toBeVisible();
    greyed(/^Envoyer un récapitulatif de l’échange par e-mail/u);
    await save();
    expect(await screen.findByText('Fiche enregistrée pour Bâtiplus SAS : litige.')).toBeVisible();
    expect(callState.sheets.at(-1)).toMatchObject({ outcome: 'DISPUTE', sendRecap: false, dispute: { suspendReminders: true, askCreditor: false } });
  });

  it('greys the e-mail that confirms a promise as well', async () => {
    openAs('cl', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    await userEvent.keyboard('1');
    expect(await screen.findByText('Code 3CX : PROMESSE')).toBeVisible();
    greyed(/^Envoyer l’e-mail de confirmation de promesse avec le lien de l’espace débiteur/u);
    expect(screen.getByText('Bientôt disponible : l’e-mail au débiteur depuis la fiche d’appel n’est pas encore relié à l’espace.')).toBeVisible();
  });

  it('is refused by the simulations as by the API when one of them is asked', async () => {
    const sheet: CallQualification = {
      outcome: 'DISPUTE',
      tcxCode: 'LITIGE',
      interlocutor: 'Julien FERRAND',
      notes: '',
      promise: null,
      alreadyPaid: null,
      dispute: { reason: 'Montant erroné', suspendReminders: true, askCreditor: true },
      absent: null,
      months: null,
      recall: null,
      announced: true,
      sendRecap: false,
    };
    const refused = await call('cl', '/calls/demo/qualification', sheet);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ code: 'NOT_AVAILABLE' });
    expect(
      (
        await call('cl', '/calls/demo/qualification', {
          ...sheet,
          dispute: null,
          outcome: 'ABSENT',
          tcxCode: 'ABSENT',
          absent: { voicemail: false, smsLink: false },
          sendRecap: true,
        })
      ).status,
    ).toBe(409);
    expect(callState.sheets).toHaveLength(0);
    expect((await call('cl', '/calls/demo/qualification', { ...sheet, dispute: { ...sheet.dispute!, askCreditor: false } })).status).toBe(204);
  });
});
