import { describe, expect, it } from 'vitest';
import { contactMessageBody, websiteOf } from './site';
import { technicalGroups, settingProblems } from './settingsCatalogue';

const creditor = {
  id: '0193d1a0-0000-7000-8000-000000000001',
  profile: 'CREDITOR',
  name: 'Sophie Delattre',
  email: 'sophie@exemple.fr',
  amount: 480_000,
  claimAge: 'OVER_2_YEARS',
  debtorKind: 'COMPANY',
  message: 'Bonjour,\nTrois factures.',
};
const accepts = (body: unknown) => contactMessageBody.safeParse(body).success;

describe('the contact form of the public site', () => {
  it('takes a creditor and a debtor, each with their own fields', () => {
    expect(accepts(creditor)).toBe(true);
    const { amount: _amount, claimAge: _age, debtorKind: _kind, ...shared } = creditor;
    expect(accepts({ ...shared, profile: 'DEBTOR', reason: 'DISPUTE', reference: 'LGR-2026-00142' })).toBe(true);
    expect(accepts({ ...creditor, profile: 'DEBTOR' })).toBe(false);
    expect(accepts({ ...creditor, reason: 'DISPUTE' })).toBe(false);
  });
  it.each([
    ['a name on two lines', { name: 'Sophie\nBcc: x@exemple.fr' }],
    ['a wrong address', { email: 'sophie@exemple' }],
    ['two addresses', { email: 'a@exemple.fr,b@exemple.fr' }],
    ['a phone with letters', { phone: 'appelez-moi vite' }],
    ['a fraction of a cent', { amount: 10.5 }],
    ['nothing', { amount: 0 }],
    ['an unknown choice', { claimAge: 'YESTERDAY' }],
    ['an empty message', { message: '  ' }],
    ['a message without end', { message: 'a'.repeat(5001) }],
    ['a recipient', { to: 'x@exemple.fr' }],
  ])('refuses %s', (_name, change) => {
    expect(accepts({ ...creditor, ...change })).toBe(false);
  });
});

describe('what the site shows', () => {
  it('leaves out what is not typed, and keeps the form on until it is turned off', () => {
    const shown = websiteOf({ name: ' LEGAREC ', siren: '[SIREN]', insurance: '', iban: 'FR76' });
    expect(shown).toMatchObject({ name: 'LEGAREC', siren: null, insurance: null, email: null, form: true });
    expect(shown).not.toHaveProperty('iban');
    expect(websiteOf({ form: 'false' }).form).toBe(false);
    expect(websiteOf(null).form).toBe(true);
  });
});

describe('Paramètres techniques › Site vitrine', () => {
  const section = technicalGroups()
    .flatMap((group) => group.items)
    .find((item) => item.id === 'site')!;
  it('sends to an address of the firm only, and lets the legal texts empty', () => {
    expect(settingProblems(section, { recipient: 'jl@legarec.fr', insurance: '', mediator: '', retention: '', form: false })).toEqual({});
    for (const recipient of ['', 'contact@exemple.fr', 'contact@legarec.fr.exemple.fr', 'a@legarec.fr,b@legarec.fr'])
      expect(settingProblems(section, { recipient })).toHaveProperty('recipient');
    expect(settingProblems(section, { retention: 'a'.repeat(301) })).toHaveProperty('retention');
  });
});
