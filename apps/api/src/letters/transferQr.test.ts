// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { letterLayout } from './layout';
import { qrCodeSvg, transferQrSvg } from './transferQr';

const templates = fileURLToPath(new URL('../../templates/pdf/', import.meta.url));
// An IBAN with a valid key and a BIC of the right shape, as in the tests of the letters: not the account of the firm.
const FIRM = { holder: 'LEGAREC – compte dédié', iban: 'FR76 3000 1007 9412 3456 7890 185', bic: 'BDFEFRPP', cents: 1_864_000, reference: 'LGR-2026-04812' };
/** What a banking app reads in the QR code of FIRM: the account, the amount asked and the reference of the case, nothing else. */
const EPC = ['BCD', '002', '1', 'SCT', 'BDFEFRPP', 'LEGAREC – compte dédié', 'FR7630001007941234567890185', 'EUR18640.00', '', '', 'LGR-2026-04812'].join('\n');
/** The block of the mentions of a letter, with `qr` in its payment box, as the letter preparer gives it. */
const mentions = (qr: string) =>
  letterLayout(templates).engine.compile('{{> mentions_recouvrement}}', { strict: true })({
    cabinet: {
      nom: 'LEGAREC',
      adresse: '18 rue de la Paix, 75002 Paris',
      siren: '123 456 789',
      titulaire: 'LEGAREC – compte dédié',
      ordre_cheques: 'LEGAREC',
      adresse_cheques: '18 rue de la Paix, 75002 Paris',
      banque: '',
      bic: 'BDFEFRPP',
    },
    creancier: { nom: 'Matériaux Delta', adresse: '', siren: '' },
    dossier: { reference: 'LGR-2026-04812' },
    creance: { factures: [], principal: '18 600,00 €', interets: '0,00 €', indemnites: '40,00 €' },
    paiement: { iban: 'FR76 3000 1007 9412 3456 7890 185', lien: 'paiement.legarec.fr', qr },
  });

describe('the transfer QR code of a letter (07/12/2026)', () => {
  it('draws the dedicated account, the amount asked and the reference of the case, as a banking app reads them', async () => {
    const svg = await transferQrSvg(FIRM);
    expect(svg).toBe(await qrCodeSvg(EPC));
    expect(svg).toMatch(/^<svg viewBox="0 0 \d+ \d+" shape-rendering="crispEdges">/u);
    expect(svg).not.toContain('http');
  });

  it('is printed in the payment box, beside the transfer details', async () => {
    const html = mentions(await transferQrSvg(FIRM));
    const box = html.slice(html.indexOf('<div class="box payment">'));
    expect(box).toMatch(/^<div class="box payment">\s*<div class="qr" role="img" aria-label="QR code de virement"><svg /u);
    expect(box).toContain(`<div class="qr" role="img" aria-label="QR code de virement">${await qrCodeSvg(EPC)}</div>`);
    expect(box).toContain(
      "Ou scannez le code ci-contre avec l'application de votre banque : bénéficiaire, IBAN, montant et référence sont déjà remplis. Vérifiez-les avant de valider.",
    );
  });

  it('leaves nothing while the IBAN is missing or between brackets, nor for another value it needs', async () => {
    for (const changed of [{ iban: '' }, { iban: '[IBAN DU COMPTE DÉDIÉ]' }, { bic: '[BIC]' }, { holder: '[TITULAIRE DU COMPTE]' }, { cents: 0 }]) {
      const qr = await transferQrSvg({ ...FIRM, ...changed });
      expect(qr).toBe('');
      const html = mentions(qr);
      expect(html).not.toContain('<svg');
      expect(html).not.toContain('class="qr"');
      expect(html).not.toContain('scannez');
      // The transfer stays written, as before.
      expect(html).toContain('<b>Par virement</b> sur le compte dédié');
    }
  });
});
