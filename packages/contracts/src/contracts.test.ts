import { afterEach, describe, expect, it } from 'vitest';
import {
  readMessage,
  linkOf,
  writeMessage,
  formatPhone as writePhone,
  accessCode,
  allocatePayment,
  canAccessTechnicalSettings,
  canActOnCase,
  canReadCase,
  CENTS_SEPARATOR_OPTIONS,
  centsMark,
  centsSeparatorOf,
  firmGroups,
  formatCents,
  formatExact,
  formatEuros,
  readCentsSeparatorFrom,
  setCentsSeparator,
  wholeEuros,
  withCentsMark,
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
    // Amounts stacked above a total: a round one keeps its cents (19/12/2026).
    expect(formatExact(4820000).replace(/[\u00a0\u202f]/g, ' ')).toBe('48 200.00 €');
    expect(formatCents(4820000, { decimals: 'never' }).replace(/[\u00a0\u202f]/g, ' ')).toBe('48 200 €');
    expect(formatEuros(0.0042, { minimumFractionDigits: 2, maximumFractionDigits: 4 }).replace(/[\u00a0\u202f]/g, ' ')).toBe('0.0042 €');
    // Typed with a point or a comma, both read.
    expect(parseCents('1 250,5 €')).toBe(125050);
    expect(parseCents('1 250,50')).toBe(125050);
    expect(parseCents('1250.5')).toBe(125050);
    expect(parseCents('13\u202f547.25\u00a0€')).toBe(1354725);
    expect(parseCents('abc')).toBeNull();
  });
  describe('with the separator chosen by the firm (14/12/2026)', () => {
    const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
    afterEach(() => {
      setCentsSeparator('point');
      readCentsSeparatorFrom(() => undefined);
    });

    it('writes the comma before the cents once a screen is told, and the point again after', () => {
      setCentsSeparator('comma');
      expect(formatCents(1354725)).toBe('13\u202f547,25\u00a0€');
      expect(plain(formatCents(4820000, { decimals: 'always' }))).toBe('48 200,00 €');
      expect(plain(formatCents(4820000))).toBe('48 200 €');
      expect(plain(formatCents(125050, { decimals: 'never' }))).toBe('1 251 €');
      expect(plain(formatEuros(0.0042, { minimumFractionDigits: 2, maximumFractionDigits: 4 }))).toBe('0,0042 €');
      expect(centsMark()).toBe(',');
      // What is typed is read alike, and the key figures too.
      expect(parseCents(plain(formatCents(125050)))).toBe(125050);
      expect(plain(wholeEuros('Encaissé : 1 250,50 €'))).toBe('Encaissé : 1 251 €');
      setCentsSeparator('point');
      expect(plain(formatCents(125050))).toBe('1 250.50 €');
    });

    it('prefers the separator of the request or the task under way, then the one given', () => {
      let under: 'point' | 'comma' | undefined = 'comma';
      readCentsSeparatorFrom(() => under);
      expect(plain(formatCents(125050))).toBe('1 250,50 €');
      expect(plain(formatCents(125050, { separator: 'point' }))).toBe('1 250.50 €');
      under = undefined;
      expect(plain(formatCents(125050))).toBe('1 250.50 €');
    });

    it('is the point unless the comma is recorded, as the two choices of Paramètres › Cabinet say', () => {
      expect(CENTS_SEPARATOR_OPTIONS.map(centsSeparatorOf)).toEqual(['point', 'comma']);
      expect([null, undefined, '', 'Virgule'].map(centsSeparatorOf)).toEqual(['point', 'point', 'point', 'point']);
      const field = firmGroups()
        .flatMap((group) => group.items)
        .find((item) => item.id === 'cabinet')
        ?.blocks.flatMap((block) => block.fields)
        .find((item) => item.id === 'cents');
      expect(field).toMatchObject({ kind: 'select', label: 'Séparateur des centimes', value: CENTS_SEPARATOR_OPTIONS[0] });
      // Each choice shows what it writes.
      expect(CENTS_SEPARATOR_OPTIONS.map((option, index) => option.includes(formatCents(1354725, { separator: index ? 'comma' : 'point' })))).toEqual([
        true,
        true,
      ]);
    });

    it('rewrites the amounts of a text written elsewhere, and nothing else', () => {
      const text = 'Promesse de 1 250.50 € le 05/12, puis 300,00\u00a0€ ; taux 10,15 %, 2,5 × 15.01 €, version 1.20.';
      expect(withCentsMark(text, 'comma')).toBe('Promesse de 1 250,50 € le 05/12, puis 300,00\u00a0€ ; taux 10,15 %, 2,5 × 15,01 €, version 1.20.');
      expect(withCentsMark(text, 'point')).toBe('Promesse de 1 250.50 € le 05/12, puis 300.00\u00a0€ ; taux 10,15 %, 2,5 × 15.01 €, version 1.20.');
    });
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
    // The Developer: every case read and acted on, a Director's too (19/12/2026, « sans limite »).
    expect(canReadCase(actor('DEVELOPER'), other)).toBe(true);
    expect(canActOnCase(actor('DEVELOPER'), { officerId: 'd', officerRole: 'DIRECTOR' })).toBe(true);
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
  it('reads a table, its first row as headers, and writes it back (22/12/2026)', () => {
    const text = 'Votre solde :\n\n| Facture | Montant |\n| F-1 | **120 €** |\n| A \\| B |  |';
    const blocks = readMessage(text);
    expect(blocks).toEqual([
      { paragraph: [{ text: 'Votre solde :' }] },
      {
        table: [
          [[{ text: 'Facture' }], [{ text: 'Montant' }]],
          [[{ text: 'F-1' }], [{ text: '120 €', bold: true }]],
          [[{ text: 'A | B' }], []],
        ],
      },
    ]);
    expect(readMessage(writeMessage(blocks))).toEqual(blocks);
    // Rows of unequal length are completed; six columns at most; a line that is not closed stays text.
    expect(readMessage('| a | b |\n| c |')).toEqual([
      {
        table: [
          [[{ text: 'a' }], [{ text: 'b' }]],
          [[{ text: 'c' }], []],
        ],
      },
    ]);
    expect(readMessage('| 1 | 2 | 3 | 4 | 5 | 6 | 7 |')[0]).toMatchObject({ table: [{ length: 6 }] });
    expect(readMessage('| a | b')).toEqual([{ paragraph: [{ text: '| a | b' }] }]);
  });
  it('reads a link and writes it back, in a table too; anything else in brackets is text (22/12/2026)', () => {
    const text =
      'Payez sur **[votre espace](https://paiement.legarec.fr)** ou [écrivez](mailto:contact@legarec.fr).\n\n| Lien |\n| [a \\| b](https://x.fr/?q=1&r=2) |';
    const blocks = readMessage(text);
    expect(blocks[0]).toEqual({
      paragraph: [
        { text: 'Payez sur ' },
        { text: 'votre espace', bold: true, href: 'https://paiement.legarec.fr' },
        { text: ' ou ' },
        { text: 'écrivez', href: 'mailto:contact@legarec.fr' },
        { text: '.' },
      ],
    });
    expect(blocks[1]).toEqual({ table: [[[{ text: 'Lien' }]], [[{ text: 'a | b', href: 'https://x.fr/?q=1&r=2' }]]] });
    expect(writeMessage(blocks)).toBe(text);
    for (const typed of ['[pièce jointe]', 'Voir [1] (page 2)', '[x](javascript:alert(1))', '[x](file:///etc)', '[](https://x.fr)']) {
      expect(readMessage(typed)).toEqual([{ paragraph: [{ text: typed }] }]);
      expect(readMessage(writeMessage(readMessage(typed)))).toEqual(readMessage(typed));
    }
    // Typed as text, it stays text.
    const typed = [{ paragraph: [{ text: '[x](https://x.fr)' }] }];
    expect(readMessage(writeMessage(typed))).toEqual(typed);
  });
  it('makes the address of a link whole, and refuses what is not one', () => {
    expect(linkOf(' legarec.fr/aide ')).toBe('https://legarec.fr/aide');
    expect(linkOf('contact@legarec.fr')).toBe('mailto:contact@legarec.fr');
    expect(linkOf('http://x.fr:8080/a')).toBe('http://x.fr:8080/a');
    expect(linkOf('https://x.fr/a_(b)*')).toBe('https://x.fr/a_%28b%29%2A');
    for (const refused of [
      '',
      'facture',
      'deux mots.fr',
      'javascript:alert(1)',
      'data:text/html,x',
      'file:///etc/hosts',
      'https://',
      'https://banque.fr@x.fr',
      'https://10.0.0.1',
    ])
      expect(linkOf(refused)).toBeNull();
  });
});
