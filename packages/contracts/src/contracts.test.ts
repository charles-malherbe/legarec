import { describe, expect, it } from 'vitest';
import {
  readMessage,
  writeMessage,
  formatPhone as writePhone,
  accessCode,
  allocatePayment,
  canAccessTechnicalSettings,
  canActOnCase,
  canReadCase,
  formatCents,
  formatEuros,
  isValidSiret,
  measureSms,
  parseCents,
  sirenOf,
  TCX_CODES,
  CALL_DISPUTE_REASONS,
  callQualification,
} from './index';

describe('money', () => {
  it('formats and parses French amounts in cents', () => {
    expect(formatCents(4820000).replace(/[\u00a0\u202f]/g, ' ')).toBe('48 200 €');
    // A decimal point before the cents (13/12/2026), the groups of digits as in fr-FR.
    expect(formatCents(125050).replace(/[\u00a0\u202f]/g, ' ')).toBe('1 250.50 €');
    expect(formatCents(1354725)).toBe('13\u202f547.25\u00a0€');
    expect(formatCents(-1354725).replace(/[\u00a0\u202f]/g, ' ')).toBe('-13 547.25 €');
    expect(formatCents(4820000, { decimals: 'always' }).replace(/[\u00a0\u202f]/g, ' ')).toBe('48 200.00 €');
    // The key figures of a page: to the nearest euro (03/12/2026).
    expect(formatCents(125050, { decimals: 'never' }).replace(/[\u00a0\u202f]/g, ' ')).toBe('1 251 €');
    expect(formatCents(4820000, { decimals: 'never' }).replace(/[\u00a0\u202f]/g, ' ')).toBe('48 200 €');
    expect(formatEuros(0.0042, { minimumFractionDigits: 2, maximumFractionDigits: 4 }).replace(/[\u00a0\u202f]/g, ' ')).toBe('0.0042 €');
    // Typed with a point or a comma, both read.
    expect(parseCents('1 250,5 €')).toBe(125050);
    expect(parseCents('1 250,50')).toBe(125050);
    expect(parseCents('1250.5')).toBe(125050);
    expect(parseCents('13\u202f547.25\u00a0€')).toBe(1354725);
    expect(parseCents('abc')).toBeNull();
  });
  it('applies a partial payment to interest first', () => {
    expect(allocatePayment(1500, { interest: 1000, principal: 9000, fees: 0 })).toEqual({ interest: 1000, principal: 500, fees: 0, remainder: 0 });
  });
});

describe('case access', () => {
  const actor = (role: Parameters<typeof canReadCase>[0]['role']) => ({ role, userId: 'me', activeDelegations: [] });
  const other = { officerId: 'x', officerRole: 'CLAIMS_OFFICER' as const };
  const free = { officerId: null, officerRole: null };
  const mine = { officerId: 'me', officerRole: 'DIRECTOR' as const };
  it('lets the Director read everything but act only on their own cases', () => {
    expect(canReadCase(actor('DIRECTOR'), other)).toBe(true);
    expect(canActOnCase(actor('DIRECTOR'), other)).toBe(false);
    expect(canActOnCase(actor('DIRECTOR'), mine)).toBe(true);
  });
  it('limits the other roles', () => {
    expect(canActOnCase(actor('COLLECTION_MANAGER'), other)).toBe(true);
    expect(canActOnCase(actor('COLLECTION_MANAGER'), free)).toBe(true);
    expect(canReadCase(actor('COLLECTION_MANAGER'), { officerId: 'd', officerRole: 'DIRECTOR' })).toBe(false);
    expect(canReadCase(actor('CLAIMS_OFFICER'), free)).toBe(false);
    expect(canReadCase(actor('DEVELOPER'), other)).toBe(false);
    expect(canAccessTechnicalSettings(actor('COLLECTION_MANAGER'))).toBe(false);
  });
});

describe('debtor access', () => {
  it('checks the SIRET key', () => {
    expect(isValidSiret('732 829 320 00074')).toBe(true);
    expect(isValidSiret('732 829 320 00075')).toBe(false);
    expect(sirenOf('732 829 320 00074')).toBe('732829320');
  });
  it('accepts lowercase codes and refuses I and O', () => {
    expect(accessCode.parse('kxpm')).toBe('KXPM');
    expect(accessCode.safeParse('KIPM').success).toBe(false);
  });
});

it('drops to 70 characters with ê, ç or a typographic apostrophe', () => {
  expect(measureSms("Bonjour, l'echeance du 05/12").limit).toBe(160);
  for (const char of ['ê', 'ç', '’', '«']) expect(measureSms(`a${char}`).limit).toBe(70);
  expect(measureSms('a'.repeat(161)).segments).toBe(2);
});

it('keeps the 3CX codes of the mockup', () => {
  expect(Object.values(TCX_CODES)).toEqual(['PROMESSE', 'ECHEANCIER', 'RAPPEL', 'LITIGE', 'DEJA_PAYE', 'ABSENT', 'NON_REPONSE', 'FAUX_NUMERO']);
});

it('keeps the reasons of a contestation of the call sheet of the mockup, and takes no other', () => {
  expect(CALL_DISPUTE_REASONS).toEqual(['Marchandise ou prestation non conforme', 'Montant erroné', 'Facture non reçue', 'Avoir en attente', 'Autre motif']);
  const dispute = callQualification.shape.dispute.unwrap();
  const takes = (reason: string) => dispute.safeParse({ reason, suspendReminders: true, askCreditor: false }).success;
  expect([takes('Montant erroné'), takes('La prestation n’est pas conforme'), takes('')]).toEqual([true, false, false]);
});

describe('phone numbers', () => {
  it.each([
    ['0612345678', '06 12 34 56 78'],
    ['+33 6 12 34 56 78', '06 12 34 56 78'],
    ['0033612345678', '06 12 34 56 78'],
    ['+33 (0)1 87 88 02 98', '01 87 88 02 98'],
    ['06.12.34.56.78', '06 12 34 56 78'],
    ['+3222345678', '+32 2 234 56 78'],
  ])('writes %s as %s', (typed, written) => expect(writePhone(typed)).toBe(written));
  it('leaves a number it does not know as typed', () => expect(writePhone('12 34')).toBe('12 34'));
});

describe('text of a message', () => {
  it('reads bold, italic, bullets and numbered items', () => {
    expect(readMessage('Le solde : **4 320 €**, *avant* le 05/12.\n\n- F-1\n- F-2\n\n1. Virement\n2) Chèque')).toEqual([
      { paragraph: [{ text: 'Le solde : ' }, { text: '4 320 €', bold: true }, { text: ', ' }, { text: 'avant', italic: true }, { text: ' le 05/12.' }] },
      { bullets: [[{ text: 'F-1' }], [{ text: 'F-2' }]] },
      { numbers: [[{ text: 'Virement' }], [{ text: 'Chèque' }]] },
    ]);
  });
  it('keeps a star without its pair, and an escaped one, as typed', () => {
    expect(readMessage('5 * 3 = 15')).toEqual([{ paragraph: [{ text: '5 * 3 = 15' }] }]);
    expect(readMessage('\\*\\*pas en gras\\*\\*')).toEqual([{ paragraph: [{ text: '**pas en gras**' }] }]);
  });
  it('reads a plain text as before: paragraphs at blank lines', () => {
    expect(readMessage('Bonjour,\n\nMerci.\n \n')).toEqual([{ paragraph: [{ text: 'Bonjour,' }] }, { paragraph: [{ text: 'Merci.' }] }]);
  });
  it('writes back what it reads', () => {
    const text = 'Le solde : **4 320 €**, *avant* le 05/12, ***urgent***.\n\n- F-1\n- \\*F-2\n\n1. Virement\n2. Chèque';
    expect(writeMessage(readMessage(text))).toBe(text);
  });
});
