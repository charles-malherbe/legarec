import { describe, expect, it } from 'vitest';
import {
  catalogueZones,
  sampleClaim,
  SMS_STOP_NOTICE,
  specOf,
  storedSource,
  TEMPLATE_CATALOGUE,
  templateFile,
  zonesOfFile,
  zonesOfStored,
} from './templateCatalogue';
import { measureSms } from './sms';
import { checkTextTemplate, fill } from './textTemplate';

/**
 * A plan is signed online in the debtor's space with a one-time code (question 449, 12/12/2026, which replaces the « no
 * electronic signature » of question 76 for plans only); a contract is still signed on paper. Only the proposal of a plan
 * asks for a signature, and none promises a qualified electronic signature.
 */
it('asks for a signature online for the proposal of a plan only', () => {
  const proposal = TEMPLATE_CATALOGUE.find((entry) => entry.name === 'Proposition d’échéancier');
  for (const entry of TEMPLATE_CATALOGUE.filter((item) => item !== proposal))
    expect(`${entry.usedBy} ${entry.subject ?? ''} ${entry.body}`, entry.id).not.toMatch(/signature électronique|signer électroniquement|signez/iu);
  expect(`${proposal?.subject ?? ''} ${proposal?.body ?? ''}`).not.toMatch(/signature électronique|signer électroniquement/iu);
  expect(proposal?.body).toMatch(/signez-la en ligne sur \{\{paiement\.lien\}\}/u);
});

describe('the templates as text (15/12/2026, end of Handlebars)', () => {
  it('are each accepted by its own checks, a reminder naming its first letter', () => {
    for (const item of TEMPLATE_CATALOGUE) {
      const report = checkTextTemplate(specOf(item), catalogueZones(item));
      expect(report.accepted, `${item.id} ${report.checks.map((check) => check.label).join(', ')}`).toBe(true);
      if (item.isReminder && item.kind !== 'SMS') expect(specOf(item).zones.find((zone) => zone.name === 'corps')?.required, item.id).toBeDefined();
    }
  });

  it('keeps the fields of a list and of an invoice out of what the firm writes, and the access code in a letter', () => {
    const letter = specOf(TEMPLATE_CATALOGUE.find((item) => item.id === 'demeure')!);
    const invoice = specOf(TEMPLATE_CATALOGUE.find((item) => item.id === 'fac-com')!);
    for (const spec of [letter, invoice]) for (const code of ['lignes', 'facture.numero', 'designation']) expect(spec.fields).not.toContain(code);
    expect(letter.fields).toContain('creance.factures');
    expect(letter.fields).not.toContain('client.nom');
    expect(invoice.fields).toContain('client.nom');
    expect(invoice.fields).not.toContain('debiteur.raison_sociale');
    expect(letter.zones.find((zone) => zone.name === 'corps')?.accessCode).toBe(true);
    expect(letter.zones.find((zone) => zone.name === 'objet')?.accessCode).toBeFalsy();
  });

  it('is downloaded as a text file of sections, and read back as it was written', () => {
    for (const item of TEMPLATE_CATALOGUE) {
      const zones = catalogueZones(item);
      const file = templateFile(item, zones);
      expect(file, item.id).toMatch(/^## /mu);
      expect(zonesOfFile(file), item.id).toEqual(zones);
      expect(zonesOfStored(storedSource(zones)), item.id).toEqual(zones);
    }
    expect(zonesOfFile('Bonjour')).toBeNull();
  });

  it('gives each example its invoices, the principal shared between them', () => {
    const { values, invoices } = sampleClaim(0);
    expect(invoices.map((invoice) => invoice.numero).join(', ')).toBe(values['creance.factures']!.replace(/ et /gu, ', '));
    expect(invoices.length).toBeGreaterThan(0);
  });
});

describe('the SMS picked in a conversation (30/12/2026)', () => {
  const picked = TEMPLATE_CATALOGUE.filter((item) => item.kind === 'SMS' && item.id !== 'sms');
  it.each([
    ['a company', 'SIREN 512 384 920'],
    ['a person', 'réf. LGR-2026-00142'],
  ])('are each one SMS for %s, the mention « STOP » included', (_, identifier) => {
    expect(picked).toHaveLength(7);
    for (const item of picked) {
      const { text, missing } = fill(item.zones[0]!.text, {
        'debiteur.identifiant': identifier,
        'dossier.gestionnaire': 'Camille LAURENT',
        'paiement.lien': 'paiement.legarec.fr',
      });
      expect(missing, item.id).toEqual([]);
      expect(text, item.id).toContain(identifier);
      expect(measureSms(`${text} ${SMS_STOP_NOTICE}`), item.id).toMatchObject({ segments: 1, unicode: false });
    }
  });
  it('say neither an amount nor the creditor: someone else may read the phone', () => {
    for (const item of picked) expect(item.zones[0]!.text, item.id).not.toMatch(/\{\{(creance|creancier)\./u);
  });
});
