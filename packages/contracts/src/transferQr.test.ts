import { describe, expect, it } from 'vitest';
import { transferQrText } from './transferQr';

// An IBAN with a valid key and a BIC of the right shape, as in the tests of the letters: not the account of the firm.
const FIRM = { holder: 'Legarec Recouvrement', iban: 'FR76 3000 1007 9412 3456 7890 185', bic: 'BDFE FR PP', cents: 1_860_050, reference: 'LGR-2026-0142' };

describe('the text of a transfer QR code (EPC069-12, 07/12/2026)', () => {
  it('names the account, the amount still owed and the reference of the case, as a banking app reads them', () => {
    expect(transferQrText(FIRM)).toBe(
      ['BCD', '002', '1', 'SCT', 'BDFEFRPP', 'Legarec Recouvrement', 'FR7630001007941234567890185', 'EUR18600.50', '', '', 'LGR-2026-0142'].join('\n'),
    );
    expect(transferQrText({ ...FIRM, cents: 5 })).toContain('\nEUR0.05\n');
    expect(transferQrText({ ...FIRM, holder: '  Legarec\n  Recouvrement ' })).toContain('\nLegarec Recouvrement\n');
  });

  it('gives none while a value is between brackets or missing, not valid, or when nothing is owed', () => {
    for (const changed of [
      { holder: '[TITULAIRE DU COMPTE]' },
      { iban: '[IBAN DU COMPTE DÉDIÉ]' },
      { bic: '[BIC]' },
      { holder: '' },
      { bic: ' ' },
      { reference: null },
      { reference: '' },
      { iban: 'FR76 3000 1007 9412 3456 7890 186' },
      { bic: 'BDFE' },
      { holder: 'L'.repeat(71) },
      { reference: 'R'.repeat(141) },
      { cents: 0 },
      { cents: -100 },
      { cents: 10.5 },
      { cents: 100_000_000_000 },
    ])
      expect(transferQrText({ ...FIRM, ...changed })).toBeNull();
  });

  it('never goes beyond what a QR code of a transfer may carry', () => {
    const longest = transferQrText({ ...FIRM, holder: 'É'.repeat(70), reference: 'R'.repeat(140) });
    expect(longest === null || new TextEncoder().encode(longest).byteLength <= 331).toBe(true);
  });
});
