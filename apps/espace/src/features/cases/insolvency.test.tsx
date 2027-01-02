import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { call, mockApi, openAs } from '../../testing';

// Watch of the BODACC (07/12/2026): Garage Valmont, held by the manager, is in receivership in the simulations (a
// fictitious notice). The simulated API refuses as `app.lift_insolvency` and the rules of the sendings of the API.
mockApi();
beforeEach(resetCases);

const TITLE = 'Le débiteur fait l’objet d’une procédure collective';
/** The alert at the top of the case. */
const procedure = async () => within((await screen.findByText(TITLE)).closest<HTMLElement>('[role="alert"]')!);
const answer = async (asking: Promise<Response>) => {
  const response = await asking;
  return [response.status, response.status === 204 ? null : ((await response.json()) as unknown)];
};
const LIFT = { notice: 'avis-valmont-1', count: 1, reason: 'Accord écrit du mandataire judiciaire' };

describe('a debtor in a collective procedure', () => {
  it('is said at the top of the case: the judgment, the day to declare the claim before, the notice at the BODACC', async () => {
    openAs('cl', '/debiteurs/valmont');
    const alert = await procedure();
    // The day of the browser decides whether the two months are over.
    expect(
      alert.getByText(
        /^(Déclarez la créance au mandataire judiciaire avant le 20\/01\/2027 \((dernier jour|1 jour restant|\d+ jours restants)\)|Le délai de déclaration de la créance a expiré le 20\/01\/2027)\.$/u,
      ),
    ).toBeVisible();
    for (const text of ['Redressement judiciaire ouvert le 17/11/2026', 'BODACC du 20/11/2026', 'Tribunal de commerce de Grenoble'])
      expect(alert.getByText(text)).toBeVisible();
    expect(alert.getByText(/^Relances, courriers, SMS, liens de paiement et appels sont suspendus/u)).toBeVisible();
    expect(alert.getByRole('button', { name: /Voir l’avis au BODACC/u })).toBeVisible();
    expect(alert.getByRole('button', { name: 'Lever la suspension' })).toBeVisible();
  });

  it('shows the Director the procedure on a case held by someone else, without the action', async () => {
    openAs('ad', '/debiteurs/valmont');
    const alert = await procedure();
    expect(alert.getByRole('button', { name: /Voir l’avis au BODACC/u })).toBeVisible();
    expect(alert.queryByRole('button', { name: 'Lever la suspension' })).toBeNull();
  });

  it('is lifted by the manager with a reason, confirmed with its summary; the history keeps why', async () => {
    openAs('cl', '/debiteurs/valmont');
    await userEvent.click((await procedure()).getByRole('button', { name: 'Lever la suspension' }));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Lever la suspension ?' }));
    for (const text of ['Redressement judiciaire ouvert le 17/11/2026', 'BODACC du 20/11/2026', 'Tribunal de commerce de Grenoble'])
      expect(dialog.getByText(text)).toBeVisible();
    await userEvent.type(dialog.getByLabelText(/^Motif/u), 'Accord');
    expect(dialog.getByRole('button', { name: 'Lever la suspension' })).toBeDisabled();
    await userEvent.type(dialog.getByLabelText(/^Motif/u), ' écrit du mandataire');
    await userEvent.click(dialog.getByRole('button', { name: 'Lever la suspension' }));
    expect(await screen.findByText('Suspension levée : les envois du dossier reprennent selon les règles habituelles.')).toBeVisible();
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
    const { history, insolvency } = (await (await call('cl', '/cases/valmont')).json()) as {
      history: { title: string; detail: string }[];
      insolvency: unknown;
    };
    expect(insolvency).toBeNull();
    expect(history[0]).toMatchObject({ title: 'Suspension levée malgré la procédure collective', detail: 'Accord écrit du mandataire' });
  });

  it('carries the reminder to declare the claim, with the mandataire the judgment names (17/12/2026)', async () => {
    openAs('cl', '/debiteurs/valmont');
    const alert = await procedure();
    expect(alert.getByText(/^SELARL Exemple Mandataires/u)).toBeVisible();
  });

  it('is held again by « Annuler » in the message that follows the lifting (17/12/2026)', async () => {
    openAs('cl', '/debiteurs/valmont');
    await userEvent.click((await procedure()).getByRole('button', { name: 'Lever la suspension' }));
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Lever la suspension ?' }));
    await userEvent.type(dialog.getByLabelText(/^Motif/u), 'Accord écrit du mandataire');
    await userEvent.click(dialog.getByRole('button', { name: 'Lever la suspension' }));
    await screen.findByText('Suspension levée : les envois du dossier reprennent selon les règles habituelles.');
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByText(TITLE)).toBeVisible();
    const { history } = (await (await call('cl', '/cases/valmont')).json()) as { history: { title: string }[] };
    expect(history[0]).toMatchObject({ title: 'Suspension rétablie (procédure collective)' });
    // Only by whoever lifted it.
    expect(await answer(call('cl', '/cases/valmont/insolvency-restore', { count: 1 }))).toEqual([409, { code: 'CHANGED' }]);
  });

  it('is lifted by the manager alone, as the case showed it, and suspends every sending until then', async () => {
    expect(await answer(call('hb', '/cases/valmont/insolvency-lift', LIFT))).toEqual([403, { code: 'FORBIDDEN' }]);
    expect((await call('ad', '/cases/valmont/insolvency-lift', LIFT)).status).toBe(403);
    expect((await call('cl', '/cases/valmont/insolvency-lift', { ...LIFT, reason: 'Accord' })).status).toBe(422);
    expect(await answer(call('cl', '/cases/valmont/insolvency-lift', { ...LIFT, count: 2 }))).toEqual([409, { code: 'CHANGED' }]);
    const refused = [409, { code: 'DEBTOR_INSOLVENT' }];
    expect(
      await answer(call('cl', '/cases/valmont/reminders', { channel: 'EMAIL', template: 'FRIENDLY', recipient: 'contact@garage-valmont.example' })),
    ).toEqual(refused);
    expect(await answer(call('cl', '/cases/valmont/payment-links', { channel: 'SMS', recipient: '06 12 48 77 03' }))).toEqual(refused);
    const offered = async () =>
      ((await (await call('cl', '/calls')).json()) as { targets: { caseId: string }[] }).targets.some((item) => item.caseId === 'valmont');
    expect(await offered()).toBe(false);
    expect(await answer(call('cl', '/cases/valmont/insolvency-lift', LIFT))).toEqual([204, null]);
    expect(await offered()).toBe(true);
    // Nothing left to lift.
    expect(await answer(call('cl', '/cases/valmont/insolvency-lift', LIFT))).toEqual([409, { code: 'CHANGED' }]);
  });
});
