// @vitest-environment node
import {
  AUTOMATIC_EMAILS,
  emailConfig,
  emailFile,
  FIRM_ONLY_EMAILS,
  isFirmOnlyEmail,
  REMINDER_EMAILS,
  REPLY_ACCEPTED,
  SECURITY_EMAILS,
  TRANSACTIONAL_EMAILS,
} from '@legarec/contracts';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderDemonstration } from './demonstration';
import { EmailRenderer, TEMPLATES_DIR } from './renderer';

// Fictitious configuration, as in emails.test.ts: the firm's values stay out of the repository's code.
const config = emailConfig.parse({
  firm_name: 'LEGAREC',
  firm_tagline: 'Cabinet de recouvrement amiable',
  logo_url: 'https://media.legarec.fr/e-mails/v2/legarec-logo-en-tete.png',
  logo_width: 260,
  logo_dark_url: 'https://media.legarec.fr/e-mails/v2/legarec-logo-en-tete-negatif.png',
  firm_siren: '[SIREN]',
  phone: '01 87 88 02 98',
  phone_href: '+33187880298',
  collection_email: 'recouvrement@legarec.fr',
  support_email: 'support@legarec.fr',
  portal_url: 'https://paiement.legarec.fr',
  portal_label: 'paiement.legarec.fr',
  account_holder: '[TITULAIRE DU COMPTE]',
  iban: '[IBAN DU COMPTE DÉDIÉ]',
  bic: '[BIC]',
  cheque_payee: '[ORDRE DES CHÈQUES]',
  cheque_address: '[ADRESSE D’ENVOI DES CHÈQUES]',
  plan_approval_threshold: '6 mois',
  firm_address: '[ADRESSE DU CABINET]',
  website_url: 'https://www.legarec.fr',
  website_label: 'www.legarec.fr',
});
const portals = {
  STAFF_PORTAL_URL: 'https://espace.legarec.fr',
  PARTNER_PORTAL_URL: 'https://partenaires.legarec.fr',
  DEBTOR_PORTAL_URL: 'https://paiement.legarec.fr',
};
const kit = new EmailRenderer(TEMPLATES_DIR);

/** What identifies someone in the samples of the kit, which name real companies: none of it shows here. */
const SAMPLES = JSON.parse(readFileSync(join(process.cwd(), 'kits/emails-handlebars/samples.json'), 'utf8')) as object;
const IDENTIFYING = new Set(['company_name', 'contact_name', 'debtor_name', 'siren', 'establishment', 'changed_by']);
const identities = (value: unknown, key = ''): string[] => {
  if (Array.isArray(value)) return value.flatMap((item) => identities(item, key));
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([name, item]) =>
      // A creditor and a person are « name » too.
      name === 'name' && typeof item === 'string' && ['creditor', 'inviter', 'device'].includes(key) ? [item] : identities(item, name),
    );
  return typeof value === 'string' && IDENTIFYING.has(key) ? [value] : [];
};

describe('« E-mails transactionnels » of Paramètres › Modèles (13/12/2026)', () => {
  it('lists each template of the kit and of its additions once, the reminders of « Recouvrement » excepted', () => {
    const templates = readdirSync(join(TEMPLATES_DIR, 'templates')).map((file) => file.replace(/\.hbs$/u, ''));
    const listed = TRANSACTIONAL_EMAILS.map((item) => item.id);
    expect(new Set(listed).size).toBe(listed.length);
    // « Rappel avant échéance », written by the firm in React Email only (17/12/2026), has no file of the kit.
    expect([...FIRM_ONLY_EMAILS]).toEqual(['reminder-0']);
    expect([...listed.filter((id) => !isFirmOnlyEmail(id)), ...REMINDER_EMAILS].sort()).toEqual(templates.sort());
    expect([...REMINDER_EMAILS]).toEqual(REPLY_ACCEPTED);
    expect(AUTOMATIC_EMAILS.filter((name) => !(listed as string[]).includes(name))).toEqual([...REMINDER_EMAILS]);
  });

  it('says which ones Legarec does not send yet', () => {
    expect(
      TRANSACTIONAL_EMAILS.filter((item) => !item.sent)
        .map((item) => item.id)
        .sort(),
    ).toEqual([
      'cheque-bounced',
      'creditor-new-activity',
      'debtor-request-received',
      'email-verification',
      'import-report',
      'installment-missed',
      'notifications-digest',
      'payment-plan-approval-request',
      'payment-plan-decision',
      'receipt',
      'reminder-0',
    ]);
  });

  it.each(TRANSACTIONAL_EMAILS.map((item) => item.id))('renders %s with the demonstration only', async (id) => {
    const { subject, html, text } = await renderDemonstration(kit, id, config, portals);
    expect(subject.trim()).not.toBe('');
    expect(subject).not.toMatch(/\{\{|undefined/u);
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    // The firm's render (17/12/2026): the style of Outlook for Windows in the head, and a text part.
    expect(html).toMatch(/<!--\[if mso\]><style type="text\/css">[^<]*<\/style><!\[endif\]--><\/head>/u);
    expect(text.trim().length).toBeGreaterThan(50);
    expect(text).not.toMatch(/\{\{|undefined|<\/?[a-z]/u);
    // No access code here (only the reminders 1 to 3 carry one, in their body), no address of an example, no « Payer ».
    expect(`${subject}\n${html}`).not.toMatch(/access_code|Code de paiement|exemple\.fr|>\s*Payer\s*</u);
    for (const identity of new Set(identities(SAMPLES))) expect(`${subject}\n${html}`).not.toContain(identity);
    // The demonstration's links lead to the portals, never with a token of a real link.
    for (const [, link] of html.matchAll(/href="(https?:[^"]*)"/gu))
      expect(link).toMatch(/^https:\/\/(espace|partenaires|paiement|www|media)\.legarec\.fr(\/|$)|^tel:/u);
    await expect(`${subject}\n\n${html}`).toMatchFileSnapshot(`__snapshots__/apercu/${id}.html`);
  });

  it('shows the code of signature in the body of its e-mail only', async () => {
    for (const { id } of TRANSACTIONAL_EMAILS) {
      const { subject, html } = await renderDemonstration(kit, id, config, portals);
      expect(subject).not.toContain('042917');
      expect(html.includes('042917')).toBe(id === 'plan-signature-code');
    }
  });

  it('renders the version the firm published in place of the file of the kit, never for an e-mail of security (lot H3)', async () => {
    const changed = (id: string, words: string) =>
      emailFile(`${kit.kitSubject(id)} (version du cabinet)`, kit.kitBody(id).replace('Madame, Monsieur,', `Madame, Monsieur, ${words}`));
    const before = await renderDemonstration(kit, 'case-closed', config, portals);
    const mine = kit.using({ 'case-closed': { number: 2, source: changed('case-closed', 'merci.') } });
    const after = await renderDemonstration(mine, 'case-closed', config, portals);
    expect(after.subject).toBe(`${before.subject} (version du cabinet)`);
    expect(after.html).toContain('Madame, Monsieur, merci.');
    // Still a Handlebars file in this lot (lot 4 turns it into text zones), with its text part.
    expect(after.text).toContain('Madame, Monsieur, merci.');
    // The kit itself is untouched, and a version is compiled once by number.
    expect(await renderDemonstration(kit, 'case-closed', config, portals)).toEqual(before);
    const other = kit.using({ 'case-closed': { number: 2, source: changed('case-closed', 'autre.') } });
    expect((await renderDemonstration(other, 'case-closed', config, portals)).html).toContain('merci.');
    for (const id of SECURITY_EMAILS) {
      const locked = kit.using({ [id]: { number: 3, source: emailFile('Autre objet', '<p>x</p>') } });
      expect(await renderDemonstration(locked, id, config, portals)).toEqual(await renderDemonstration(kit, id, config, portals));
    }
  });
});
