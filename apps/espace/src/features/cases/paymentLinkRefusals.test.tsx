import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { resetSettings } from '../../mocks/routes/settings';
import { call, mockApi, openAs } from '../../testing';

// The payment link of the simulations refuses as `PaymentLinks.send` of the API, in the order of its rules.
mockApi();
beforeEach(resetCases);
afterEach(resetSettings);
const email = (recipient: string, capOverride?: string) => ({ channel: 'EMAIL', recipient, ...(capOverride ? { capOverride } : {}) });
const sms = (recipient: string) => ({ channel: 'SMS', recipient });
const answer = async (response: Response) => [response.status, response.status === 204 ? null : ((await response.json()) as unknown)];
const link = async (account: string, id: string, body: unknown) => answer(await call(account, `/cases/${id}/payment-links`, body));
/** As the Director in Paramètres › Relances, on the version shown. */
const setRelances = async (values: Record<string, string>) => {
  const { version } = (await (await call('ad', '/settings/firm/relances')).json()) as { version: number };
  expect((await call('ad', `/settings/firm/relances?version=${version}`, values, 'PUT')).status).toBe(204);
};
/** A case opened here by the manager, at Médiatel: it has no first letter yet. */
const openCase = async () => {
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
    contacts: [{ kind: 'EMAIL', label: 'Comptabilité', value: 'compta@batiplus.example', primary: true }],
    invoices: [{ number: 'F-1', externalRef: '', issuedOn: '2026-08-28', dueOn: '2026-09-27', amount: 48_600, left: 48_600 }],
    scenario: 'BUSINESS',
    toMe: true,
    expected: { principal: 48_600, invoices: 1 },
  });
  expect(opened.status).toBe(200);
  return ((await opened.json()) as { id: string }).id;
};

describe('a payment link of the simulations', () => {
  it('asks the right to override first, then the case: closed, in dispute, without first letter', async () => {
    // An officer may not override the cap: refused before the case is even looked for.
    expect(await link('hb', 'nobody', email('contact@nobody.example', 'Demande expresse du débiteur'))).toEqual([403, { code: 'FORBIDDEN' }]);
    expect((await call('hb', '/cases/nobody/payment-links', email('contact@nobody.example'))).status).toBe(404);
    expect(await link('hb', 'castel', email('contact@castel.example'))).toEqual([409, { code: 'CASE_CLOSED' }]);
    expect(await link('hb', 'mistral', email('contact@mistral.example'))).toEqual([409, { code: 'CASE_DISPUTED' }]);
    expect(await link('cl', await openCase(), email('compta@batiplus.example'))).toEqual([409, { code: 'NO_FIRST_LETTER' }]);
    // A plan, even in default, stops no payment link.
    expect(await link('cl', 'nordis', email('contact@nordis.example'))).toEqual([204, null]);
  });
  it('then the hours, then the recipient: an address or a mobile of the case', async () => {
    expect(await link('cl', 'demo', email('inconnu@exemple.test'))).toEqual([409, { code: 'UNKNOWN_RECIPIENT' }]);
    expect(await link('cl', 'demo', sms('06 99 99 99 99'))).toEqual([409, { code: 'UNKNOWN_RECIPIENT' }]);
    expect(await link('cl', 'demo', sms('04 72 18 45 90'))).toEqual([422, { code: 'INVALID', fields: ['recipient'] }]);
    expect(await link('cl', 'demo', sms('06 12 48 77 03'))).toEqual([204, null]);
    // Wednesday 25/11/2026 at 10:30, when every simulated sending leaves: no e-mail nor SMS on Wednesdays any more.
    await setRelances({ 'send-wed': '' });
    expect(await link('cl', 'demo', email('inconnu@exemple.test'))).toEqual([409, { code: 'OUTSIDE_HOURS' }]);
    expect(await link('cl', 'demo', sms('06 12 48 77 03'))).toEqual([409, { code: 'OUTSIDE_HOURS' }]);
  });
  it('then the cap of the debtor, which the manager overrides with a reason', async () => {
    await setRelances({ emails: '1' });
    expect(await link('cl', 'demo', email('compta@batiplus.example'))).toEqual([204, null]);
    expect(await link('cl', 'demo', email('compta@batiplus.example'))).toEqual([409, { code: 'CONTACT_CAP' }]);
    expect(await link('cl', 'demo', email('compta@batiplus.example', 'Court'))).toEqual([422, { code: 'INVALID' }]);
    expect(await link('cl', 'demo', email('compta@batiplus.example', 'Demande expresse du débiteur'))).toEqual([204, null]);
    const { history } = (await (await call('cl', '/cases/demo')).json()) as { history: { title: string; detail: string }[] };
    expect(history.slice(0, 2).map((entry) => entry.title)).toEqual(['Lien de paiement envoyé', 'Dérogation au plafond de contacts']);
  });
  it('is said in the form, and nothing has left', async () => {
    await setRelances({ 'send-wed': '' });
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer un lien de paiement' }));
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Envoyer le lien' }));
    expect(await screen.findByText('Le lien n’est pas parti : l’envoi est hors des plages autorisées.')).toBeVisible();
  });
});
