import type { PaymentPlan } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { resetCollection } from '../../mocks/routes/collection';
import { resetSettings } from '../../mocks/routes/settings';
import { call, mockApi, openAs } from '../../testing';

const server = mockApi();
afterEach(() => {
  resetCases();
  resetCollection();
  resetSettings();
});
const inDialog = async () => within(await screen.findByRole('alertdialog'));
const closed = () => waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
const REMINDER = '/api/payment-plans/:id/reminder';
/** What the API answers to the reminder of each plan; a plan left out is sent. */
const answers = (codes: Record<string, string | number>) =>
  http.post(REMINDER, ({ params }) => {
    const code = codes[String(params.id)];
    if (code === undefined) return new HttpResponse(null, { status: 204 });
    return typeof code === 'number' ? new HttpResponse(null, { status: code }) : HttpResponse.json({ code }, { status: 409 });
  });
/** « Envoyer un rappel » of the plan shown, then its confirmation. */
const remindShown = async () => {
  await closed();
  await userEvent.click(await screen.findByRole('button', { name: 'Envoyer un rappel' }));
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer le rappel' }));
};

/** The detail of a plan opens under its row (22/12/2026). */
const openPlan = async () => userEvent.click(await screen.findByRole('button', { name: /^SCI Les Tilleuls/u }));

describe('the reminder of one installment (question 221)', () => {
  it('says under the plan why the API refused it, and is not told as a failure', async () => {
    server.use(answers({ p1: 'CONTACT_CAP' }));
    openAs('cl', '/echeanciers');
    await openPlan();
    await remindShown();
    const detail = screen.getByRole('region', { name: 'Détail de l’échéancier de SCI Les Tilleuls' });
    expect(await within(detail).findByText('Le rappel n’est pas parti : le plafond de contacts de ce débiteur est atteint.')).toBeVisible();
    await closed();
    expect(screen.queryByText(/L’action n’a pas abouti/u)).toBeNull();
    expect(screen.queryByText(/Rappel de l’échéance envoyé/u)).toBeNull();
  });

  it('keeps the reason with its plan until the next sending', async () => {
    server.use(answers({ p1: 'INSTALLMENT_CHANGED' }));
    openAs('cl', '/echeanciers');
    await openPlan();
    await remindShown();
    const reason = 'Le rappel n’est pas parti : la prochaine échéance n’est plus celle qui a été confirmée.';
    expect(await screen.findByText(reason)).toBeVisible();
    await closed();
    await userEvent.click(screen.getByRole('button', { name: /^Transports Lemaire/u }));
    expect(screen.queryByText(reason)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^SCI Les Tilleuls/u }));
    expect(screen.getByText(reason)).toBeVisible();
    // Sent this time, by the simulated API: the reason goes.
    server.resetHandlers();
    await remindShown();
    expect(await screen.findByText('Rappel de l’échéance envoyé à SCI Les Tilleuls par e-mail.')).toBeVisible();
    expect(screen.queryByText(reason)).toBeNull();
  });

  it('gives the refusal of the simulated API when the key of Resend is revoked', async () => {
    expect((await call('ad', '/secrets/k-resend/revoke', {})).status).toBe(204);
    openAs('cl', '/echeanciers');
    await openPlan();
    await remindShown();
    expect(await screen.findByText('Le rappel n’est pas parti : le service d’envoi n’est pas encore configuré.')).toBeVisible();
  });

  it.each([
    ['an error of the server', 500],
    ['a conflict without a known reason', 'CHANGED'],
  ])('keeps the confirmation open with the usual message after %s', async (_name, answer) => {
    server.use(answers({ p1: answer }));
    openAs('cl', '/echeanciers');
    await openPlan();
    await remindShown();
    const dialog = await inDialog();
    expect(await dialog.findByText('L’action n’a pas abouti. Rien n’a été enregistré : réessayez.')).toBeVisible();
    expect(screen.queryByText(/Le rappel n’est pas parti/u)).toBeNull();
  });
});

describe('grouped reminders of installments (Director)', () => {
  /** The Director acting on every plan of the list, the reminders answered as given; then the plans named are ticked. */
  const tick = async (codes: Record<string, string | number>, names: string[]) => {
    const data = (await (await call('ad', '/payment-plans')).json()) as { plans: PaymentPlan[] };
    server.use(
      http.get('/api/payment-plans', () => HttpResponse.json({ ...data, plans: data.plans.map((plan) => ({ ...plan, canAct: true })) })),
      answers(codes),
    );
    openAs('ad', '/echeanciers');
    for (const name of names) await userEvent.click(await screen.findByRole('checkbox', { name: `Sélectionner ${name}` }));
  };
  const send = async () => {
    await closed();
    await userEvent.click(within(screen.getByRole('region', { name: 'Actions groupées' })).getByRole('button', { name: 'Envoyer un rappel' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer les rappels' }));
  };
  const checked = (name: string) => screen.getByRole('checkbox', { name: `Sélectionner ${name}` }).getAttribute('aria-checked') === 'true';

  it('names the reasons of the refusals, and keeps those plans selected', async () => {
    await tick({ p2: 'CONTACT_CAP', p4: 'CONTACT_CAP', p6: 'CASE_DISPUTED' }, ['SCI Les Tilleuls', 'Cabinet Orsay', 'Transports Lemaire', 'Julie MERCIER']);
    await send();
    expect(
      await screen.findByText(
        '1 rappel d’échéance envoyé par e-mail. 3 non envoyés : le plafond de contacts de ce débiteur est atteint (2) ; la créance est contestée ou au contentieux (1).',
      ),
    ).toBeVisible();
    expect(screen.queryByText(/n’a pas pu partir/u)).toBeNull();
    expect(['SCI Les Tilleuls', 'Cabinet Orsay', 'Transports Lemaire', 'Julie MERCIER'].map(checked)).toEqual([false, true, true, true]);
    expect(within(screen.getByRole('region', { name: 'Actions groupées' })).getByText('3 sélectionnés')).toBeVisible();
  });

  it('keeps the message of a failure, adds the reasons, and says when no reminder has left', async () => {
    await tick({ p2: 500 }, ['SCI Les Tilleuls', 'Cabinet Orsay']);
    await send();
    expect(await screen.findByText('1 rappel envoyé ; 1 rappel n’a pas pu partir, il reste sélectionné.')).toBeVisible();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner Transports Lemaire' }));
    server.use(answers({ p2: 500, p4: 500 }));
    await send();
    expect(await screen.findByText('0 rappel envoyé ; 2 rappels n’ont pas pu partir, ils restent sélectionnés.')).toBeVisible();
    server.use(answers({ p2: 500, p4: 'OUTSIDE_HOURS' }));
    await send();
    expect(
      await screen.findByText('0 rappel envoyé ; 1 rappel n’a pas pu partir, il reste sélectionné. 1 non envoyé : l’envoi est hors des plages autorisées (1).'),
    ).toBeVisible();
    server.use(answers({ p2: 'CASE_CLOSED', p4: 'CASE_CLOSED' }));
    await send();
    expect(await screen.findByText('Aucun rappel n’est parti. 2 non envoyés : le dossier est clos (2).')).toBeVisible();
    expect(['SCI Les Tilleuls', 'Cabinet Orsay', 'Transports Lemaire'].map(checked)).toEqual([false, true, true]);
  });
});
