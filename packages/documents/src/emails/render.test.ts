// @vitest-environment node
import { AUTOMATIC_EMAILS, emailConfig } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { EMAIL_NAMES, renderEmail } from './render';

const config = emailConfig.parse({
  firm_name: 'LEGAREC',
  logo_url: 'https://media.legarec.fr/e-mails/v2/legarec-logo-en-tete.png',
  logo_dark_url: 'https://media.legarec.fr/e-mails/v2/legarec-logo-en-tete-negatif.png',
  firm_siren: '[SIREN]',
  phone: '01 87 88 02 98',
  phone_href: '+33187880298',
  collection_email: 'recouvrement@legarec.fr',
  support_email: 'support@legarec.fr',
  portal_url: 'https://paiement.legarec.fr',
  portal_label: 'paiement.legarec.fr',
  account_holder: 'LEGAREC',
  iban: '[IBAN DU COMPTE DÉDIÉ]',
  bic: '[BIC]',
  cheque_payee: '[ORDRE DES CHÈQUES]',
  cheque_address: '[ADRESSE]',
  plan_approval_threshold: '6 mois',
  firm_address: '[ADRESSE DU CABINET]',
  website_url: 'https://www.legarec.fr',
  website_label: 'www.legarec.fr',
});
const closed = { case: { reference: 'LGR-2026-00142', closed_date: '07/12/2026' }, creditor: { name: 'Matériaux <Delta>' } };

describe('the e-mails rendered by React Email', () => {
  it('know the 25 e-mails of the kit, the firm’s « Rappel avant échéance », the message of a colleague and the six additions', () => {
    expect(EMAIL_NAMES).toHaveLength(33);
    expect(EMAIL_NAMES).toContain('reminder-0');
    expect(AUTOMATIC_EMAILS.every((name) => EMAIL_NAMES.includes(name))).toBe(true);
    expect(EMAIL_NAMES).toContain('staff-message');
  });

  it('give a subject on one line, an HTML with every value escaped and a text part without the hidden preheader', async () => {
    const { subject, html, text } = await renderEmail('case-closed', { ...closed, case: { ...closed.case, reference: 'A\r\nBcc: x@y.fr' } }, config);
    expect(subject).toBe('Dossier A Bcc: x@y.fr soldé');
    expect(html.startsWith('<!DOCTYPE html><html')).toBe(true);
    // The firm's render: the style of Outlook for Windows, in a conditional comment of the head.
    expect(html).toContain('<!--[if mso]>');
    expect(html).toContain('lang="fr"');
    expect(html).toContain('Matériaux &lt;Delta&gt;');
    expect(html).not.toMatch(/<!--(?! *\[if)/u);
    expect(text).toContain('VOTRE DOSSIER EST SOLDÉ');
    expect(text).toContain('Matériaux <Delta>');
    expect(text).not.toContain('aucune somme ne reste due.͏');
    expect(text.trimStart().startsWith('Le dossier')).toBe(false);
  });

  it('refuse data their schema does not accept, and drop what it does not declare', async () => {
    await expect(renderEmail('case-closed', {}, config)).rejects.toThrow();
    const { html } = await renderEmail('case-closed', { ...closed, case: { ...closed.case, access_code: 'KXPM' } }, config);
    expect(html).not.toContain('KXPM');
  });

  it('write the SIREN in groups « 512 384 920 », in the footer as for the debtor (17/12/2026)', async () => {
    const grouped = { ...config, firm_siren: '512384920' };
    const { html, text } = await renderEmail('case-closed', closed, grouped);
    expect(text).toContain('SIREN 512 384 920');
    expect(html).not.toContain('512384920');
  });
});
