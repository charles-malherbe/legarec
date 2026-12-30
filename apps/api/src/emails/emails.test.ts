// @vitest-environment node
import { AUTOMATIC_EMAILS, emailConfig, emailSchemas, REPLY_ACCEPTED, type AutomaticEmail, type EmailConfig } from '@legarec/contracts';
import Handlebars from 'handlebars';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { emailConfigOf } from './config';
import { EmailsService, AUTOMATIC_SENDER, type AutomaticMessage } from './emails.service';
import type { SettingValues } from '../modules/settings/values';
import { EmailRenderer, TEMPLATES_DIR } from './renderer';
import {
  HOURLY_QUOTA,
  QuotaExceeded,
  SHARED_MAILBOX,
  SharedMailboxIsReceiveOnly,
  StaffMessagesService,
  toBlocks,
  type StaffSender,
} from './staff-messages.service';

const KIT = join(process.cwd(), 'kits/emails-handlebars');
const ADDON = join(process.cwd(), 'kits/emails-ajout-staff-message');
// The kit writes the amounts of its samples with a decimal comma (« 11 445,48 € »); Legarec passes every amount with a
// decimal point since 13/12/2026 (« 11 445.48 € »), and the references show what is sent. The kit stays as it is.
const SAMPLES = JSON.parse(readFileSync(join(KIT, 'samples.json'), 'utf8').replace(/(\d),(\d{2})(?=[\s\u00a0\u202f]*€)/gu, '$1.$2')) as Record<
  AutomaticEmail,
  Record<string, unknown>
>;
// The kit shows a placeholder of another length: the portal only accepts four letters.
for (const sample of Object.values(SAMPLES)) {
  const entry = sample.case as Record<string, unknown> | undefined;
  if (entry) delete entry.access_code;
}
// Fictitious configuration: the firm's values stay out of the repository's code.
const config = emailConfig.parse({
  firm_name: 'LEGAREC',
  firm_siren: '[SIREN]',
  phone: '01 87 88 02 98',
  phone_href: '+33187880298',
  collection_email: 'recouvrement@legarec.fr',
  support_email: 'administratif@legarec.fr',
  portal_url: 'https://paiement.legarec.fr',
  portal_label: 'paiement.legarec.fr',
  account_holder: 'LEGAREC',
  iban: '[IBAN DU COMPTE DÉDIÉ]',
  bic: '[BIC]',
  cheque_payee: '[ORDRE DES CHÈQUES]',
  cheque_address: '[ADRESSE D’ENVOI DES CHÈQUES]',
  plan_approval_threshold: '6 mois',
  firm_address: '[ADRESSE DU CABINET]',
  website_url: 'https://www.legarec.fr',
  website_label: 'www.legarec.fr',
});
const kit = new EmailRenderer(TEMPLATES_DIR);
const renderer = { renderAutomatic: (name: AutomaticEmail, data: unknown) => kit.renderAutomatic(name, data, config) };
const count = (html: string, part: string) => html.split(part).length - 1;

/**
 * The kit as Legarec sent it before lot 2 (15/12/2026): its files rendered by Handlebars, exactly as its README describes,
 * with the additions copied beside it. It stays the reference of what the 22 e-mails of the application and the additions say;
 * the reminders say what the firm wrote (17/12/2026).
 */
const reference = (() => {
  const engine = Handlebars.create();
  const read = (...path: string[]) => readFileSync(join(TEMPLATES_DIR, ...path), 'utf8');
  engine.registerPartial('layout', read('layout.hbs'));
  for (const file of readdirSync(join(TEMPLATES_DIR, 'partials'))) engine.registerPartial(basename(file, '.hbs'), read('partials', file));
  return (name: string, data: object) => {
    const context = { ...(name in emailSchemas ? emailSchemas[name as AutomaticEmail].parse(data) : data), config };
    const subject = engine
      .compile(kit.kitSubject(name), { noEscape: true })(context)
      .replace(/[\r\n]+/gu, ' ')
      .trim();
    return { subject, html: engine.compile(kit.kitBody(name))({ ...context, subject }) };
  };
})();
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', zwnj: '\u200c' };
/** The characters a preheader is padded with, nothing a reader sees. */
const PADDING = /[\u00a0\u200b-\u200f\u2060\ufeff]|\u034f/gu;
const decoded = (html: string) =>
  html
    .replace(/&#x([0-9a-f]+);/giu, (_all, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_all, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/giu, (all, name: string) => ENTITIES[name] ?? all);
/** The hidden preheader: the first hidden block of the body, its padding of the clients left out. */
const HIDDEN_BLOCK = /<div[^>]*display:\s*none[^>]*>[\s\S]*?<\/div>(?:\s*<\/div>)?/u;
const preheaderOf = (html: string) =>
  decoded((HIDDEN_BLOCK.exec(html.replace(/<head[\s\S]*?<\/head>/u, ''))?.[0] ?? '').replace(/<[^>]*>/gu, ''))
    .replace(PADDING, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
/** What a reader sees of an e-mail: its body without its markup nor its hidden preheader, a space for each block, the spaces collapsed. */
const visibleText = (html: string) =>
  decoded(
    html
      .replace(/<head[\s\S]*?<\/head>/u, '')
      .replace(/<!--[\s\S]*?-->/gu, '')
      .replace(HIDDEN_BLOCK, '')
      .replace(/<\/?(?:html|body|table|tbody|tr|td|div|p|h1|h2|ul|ol|li|br)\b[^>]*>/giu, ' ')
      .replace(/<[^>]*>/gu, ''),
  )
    .replace(PADDING, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

/** The 22 e-mails of the application: the firm's templates (17/12/2026) say what the kit said, word for word. */
const APPLICATION = AUTOMATIC_EMAILS.filter((name) => !REPLY_ACCEPTED.includes(name));
/** The head the firm's `renderToEmail` adds for Outlook for Windows. */
const MSO_HEAD = /<!--\[if mso\]><style type="text\/css">[^<]*<\/style><!\[endif\]--><\/head>/u;

describe('kit', () => {
  it('copies every file of the kits without rewriting it', () => {
    for (const [kit, folders] of [
      [KIT, ['.', 'partials', 'templates']],
      [ADDON, ['partials', 'templates']],
    ] as const)
      for (const folder of folders)
        for (const file of readdirSync(join(kit, folder)).filter((name) => name.endsWith('.hbs') || name === 'subjects.json'))
          expect(readFileSync(join(TEMPLATES_DIR, folder, file), 'utf8')).toBe(readFileSync(join(kit, folder, file), 'utf8'));
  });
  it('has a schema and a subject for each of the 25 templates', () => {
    const subjects = JSON.parse(readFileSync(join(KIT, 'subjects.json'), 'utf8')) as object;
    expect(AUTOMATIC_EMAILS).toHaveLength(25);
    expect(Object.keys(subjects).sort()).toEqual([...AUTOMATIC_EMAILS].sort());
    expect(Object.keys(SAMPLES).sort()).toEqual([...AUTOMATIC_EMAILS].sort());
  });
  it.each(APPLICATION)('renders %s with the firm’s template, saying what the kit says', async (name) => {
    const { subject, html, text } = await renderer.renderAutomatic(name, SAMPLES[name]);
    const kitted = reference(name, SAMPLES[name]);
    expect(subject).toBe(kitted.subject);
    expect(preheaderOf(html)).toBe(preheaderOf(kitted.html));
    // « Code d'accès », as the page of access asks for it (30/12/2026); the kit still says « code de paiement ».
    expect(visibleText(html)).toBe(visibleText(kitted.html).replaceAll('code de paiement', "code d'accès"));
    expect(html).toMatch(MSO_HEAD);
    // The text part says it too, without the hidden preheader.
    expect(text).toContain(`${config.firm_name} | SIREN`);
    expect(text).not.toMatch(/<|\{\{|undefined/u);
    expect(subject).not.toMatch(/\{\{|undefined/u);
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    await expect(`${subject}\n\n${html}`).toMatchFileSnapshot(`__snapshots__/${name}.html`);
  });
  it.each(REPLY_ACCEPTED)('renders %s as the firm wrote it, with the debtor space and no payment link', async (name) => {
    const sample = SAMPLES[name] as { case: object };
    const { subject, html, text } = await renderer.renderAutomatic(name, {
      ...sample,
      case: { ...sample.case, access_code: 'KXPM' },
      invoices: [
        {
          number: 'F-1',
          issue_date: '02/12/2025',
          due_date: '02/01/2026',
          principal: '10 000.00 €',
          paid: '500.00 €',
          indemnity: '40.00 €',
          total: '9 540.00 €',
        },
        { number: 'F-2', issue_date: '02/12/2025', due_date: '02/01/2026', principal: '100.00 €', late_fees: '3.00 €', total: '103.00 €' },
      ],
    });
    expect(subject).not.toMatch(/\{\{|undefined|KXPM/u);
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    expect(html).toMatch(MSO_HEAD);
    // The firm's blocks: the summary, the means of payment of the settings, its legal reminder and the line of the case.
    for (const said of ['RÉFÉRENCES DU DOSSIER', 'Total à régler', 'Moyens de paiement']) expect(html).toContain(said);
    for (const said of [`IBAN : ${config.iban}`, `BIC : ${config.bic}`, `À l'ordre de <strong>${config.cheque_payee}</strong>`, 'article L111-8'])
      expect(decoded(html)).toContain(said);
    expect(html).toContain('Vous pouvez répondre directement à ce message.');
    // Each invoice with its own amounts (30/12/2026), and only the lines it has.
    expect(visibleText(html)).toMatch(
      /Facture n° F-1 .*?Montant initial 10 000\.00 € Déjà réglé 500\.00 € Indemnité forfaitaire de recouvrement 40\.00 € Total facture 9 540\.00 € Facture n° F-2 .*?Montant initial 100\.00 € Pénalités de retard 3\.00 € Total facture 103\.00 €/u,
    );
    if (name === 'reminder-1') expect(subject).toBe('Relance de paiement : factures F-1 et F-2 en attente de règlement');
    // Legarec's block of the debtor space, after the means of payment: the portal, the SIREN, the code.
    expect(visibleText(html)).toMatch(
      /Moyens de paiement[\s\S]*VOTRE ESPACE DE PAIEMENT Consultez votre dossier et réglez-le par virement ou par chèque sur paiement\.legarec\.fr, en vous identifiant avec votre SIREN et votre code d’accès : SIREN \S+ \S+ \S+ Code d’accès KXPM Accéder à mon dossier/u,
    );
    expect(html).toContain(`href="${config.portal_url}"`);
    // Never a payment link: no « Payer » button, payment by cheque and transfer only.
    expect(visibleText(html)).not.toMatch(/\bPayer\b|en ligne,/u);
    expect(text).toContain('KXPM');
    expect(text).toContain('Accéder à mon dossier et régler');
    await expect(`${subject}\n\n${html}`).toMatchFileSnapshot(`__snapshots__/${name}.html`);
  });
  it.each(AUTOMATIC_EMAILS.filter((name) => !REPLY_ACCEPTED.includes(name)))('never passes the access code to %s', async (name) => {
    const sample = { ...SAMPLES[name], case: { ...(SAMPLES[name].case as object), access_code: 'KXPM' } };
    expect(JSON.stringify(emailSchemas[name].parse(sample))).not.toContain('access_code');
    expect((await renderer.renderAutomatic(name, sample)).html).not.toMatch(/KXPM|EXEMPLE/u);
  });
  it.each(REPLY_ACCEPTED)('carries the access code in %s, in the body only', async (name) => {
    const { subject, html, text } = await renderer.renderAutomatic(name, {
      ...SAMPLES[name],
      case: { ...(SAMPLES[name].case as object), access_code: 'KXPM' },
    });
    expect(html).toContain('KXPM');
    expect(subject).not.toContain('KXPM');
    expect(html).not.toMatch(/href="[^"]*KXPM/u);
    expect(text).toContain('KXPM');
  });
  it.each(REPLY_ACCEPTED)('refuses %s for an individual, who has no SIREN', async (name) => {
    const sample = SAMPLES[name] as { debtor: object };
    for (const siren of ['', 'LGR-2026-00181'])
      await expect(renderer.renderAutomatic(name, { ...sample, debtor: { ...sample.debtor, siren } })).rejects.toThrow();
  });
  it('refuses incomplete data and links that are not https', async () => {
    await expect(renderer.renderAutomatic('receipt', {})).rejects.toThrow();
    await expect(renderer.renderAutomatic('staff-password-reset', { ...SAMPLES['staff-password-reset'], reset_url: 'javascript:alert(1)' })).rejects.toThrow();
  });
  it('escapes the body and keeps the subject as one line of plain text', async () => {
    const data = structuredClone(SAMPLES['creditor-new-activity']) as { case: { reference: string }; activity: { author: string } };
    data.activity.author = '<img src=x onerror=alert(1)>';
    data.case.reference = 'A & B\r\nBcc: x@y.fr';
    const { subject, html } = await renderer.renderAutomatic('creditor-new-activity', data);
    expect(html).not.toContain('<img src=x');
    expect(subject).toContain('A & B Bcc');
    expect(subject).not.toMatch(/[\r\n]/u);
  });
});

describe('the additions to the kit and the messages of colleagues, rendered with React Email', () => {
  const blocks = toBlocks(
    'Bonjour,\n\nLe solde est de **4 320,00 €**, *à régler* avant le 05/12.\n\n- F-2026-0712\n- **F-2026-0713**\n\n1. Virement\n2. Chèque',
  );
  const message = (debtor: boolean) => ({
    message: { subject: 'Votre dossier', preview: 'Bonjour,', blocks },
    case: { reference: 'LGR-2026-04812' },
    creditor: { name: 'Matériaux Delta' },
    debtor_recipient: debtor,
    sender: { full_name: 'Camille LAURENT', job_title: 'Responsable du recouvrement', email: 'cl@legarec.fr', extension: '101' },
  });
  const ADDITIONS = [
    ['creditor-request', { action_url: 'https://partenaires.legarec.fr/demandes', recipient: { first_name: 'Claire' } }, kit.renderCreditorRequest],
    ['creditor-request', { action_url: 'https://partenaires.legarec.fr/demandes' }, kit.renderCreditorRequest],
    [
      'creditor-request-contact',
      { recipient: { name: 'Bruno' }, request: { topic: 'Pièce', text: 'Le bon\nsigné', reference: 'LGR-2026-00142', client_reference: 'CLI-1' } },
      kit.renderCreditorRequestContact,
    ],
    ['creditor-request-contact', { request: { topic: 'Pièce', text: 'Le bon', reference: 'LGR-2026-00142' } }, kit.renderCreditorRequestContact],
    [
      'contact-message',
      {
        contact: {
          title: 'nouveau dossier à confier',
          name: 'Bruno',
          company: 'Delta',
          email: 'bruno@exemple.fr',
          phone: '01 23 45 67 89',
          amount: '4 800.00 €',
          claim_age: 'Plus de 2 ans',
          debtor: 'Une entreprise',
          received_at: '26 décembre 2026 à 10:00',
          message: 'Bonjour',
        },
      },
      kit.renderContactMessage,
    ],
    ['plan-signature-code', { code: '042917', minutes: 10, case: { reference: 'LGR-2026-00142' } }, kit.renderPlanSignatureCode],
    [
      'plan-signed',
      {
        action_url: 'https://paiement.legarec.fr',
        case: { reference: 'LGR-2026-00142' },
        creditor: { name: 'Transports Bernard' },
        plan: { total: '1 200.00 €', count: 3, first_due: '05/01/2027' },
        signature: { signer: 'Marc Lefèvre', signed_at: '12/12/2026 à 10:42:17', channel_label: 'par SMS' },
        attachment_name: 'echeancier-signe.pdf',
      },
      kit.renderPlanSigned,
    ],
    [
      'scheduled-report',
      {
        action_url: 'https://espace.legarec.fr/rapports',
        recipient: { first_name: 'Camille' },
        report: {
          title: 'Encaissements',
          period_label: 'novembre 2026',
          attachment_name: 'rapport.csv',
          pdf_name: 'rapport.pdf',
          items: [
            { label: 'Encaissé', value: '12 000.00 €', sub: '+4 %' },
            { label: 'Dossiers', value: '12' },
          ],
        },
      },
      kit.renderScheduledReport,
    ],
    [
      'creditor-report-available',
      { action_url: 'https://partenaires.legarec.fr/rapports', report: { month_label: 'novembre 2026', period_label: 'du 01/11 au 30/11' } },
      kit.renderReportNotice,
    ],
    ['staff-message', message(true), kit.renderStaffMessage],
    ['staff-message', message(false), kit.renderStaffMessage],
    [
      'staff-message',
      { ...message(false), case: undefined, creditor: undefined, message: { ...message(false).message, closing: 'À bientôt,' } },
      kit.renderStaffMessage,
    ],
  ] as const;
  it.each(ADDITIONS.map((entry, index) => [entry[0], index] as const))('renders %s (%i) as its Handlebars file said', async (name, index) => {
    const [, data, render] = ADDITIONS[index]!;
    const { subject, html } = await (render as (data: object, config: EmailConfig) => Promise<{ subject: string; html: string }>).call(kit, data, config);
    const kitted = reference(name, data);
    expect(subject).toBe(kitted.subject);
    // The signature of a colleague follows the model of the user since 26/12/2026: everything around it stays the kit's.
    const body = (text: string) => (name === 'staff-message' ? text.replace(/Camille LAURENT[\s\S]*?le supprimer\./u, '[signature]') : text);
    if (name === 'staff-message') expect(visibleText(html)).not.toBe(body(visibleText(html)));
    expect(body(visibleText(html))).toBe(body(visibleText(kitted.html)));
  });
});

describe('notice of a request to the creditor', () => {
  it('says that a request waits in the space, and nothing of the case', async () => {
    const { subject, html } = await kit.renderCreditorRequest(
      { action_url: 'https://partenaires.legarec.fr/demandes', recipient: { first_name: 'Claire' } },
      config,
    );
    expect(subject).toBe('Une demande du cabinet vous attend dans votre espace');
    expect(html).toContain('Bonjour Claire,');
    expect(html).toContain('href="https://partenaires.legarec.fr/demandes"');
    expect(html).toContain('onglet « Demandes »');
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    await expect(`${subject}\n\n${html}`).toMatchFileSnapshot('__snapshots__/creditor-request.html');
    expect((await kit.renderCreditorRequest({ action_url: 'https://partenaires.legarec.fr/demandes' }, config)).html).toContain('Bonjour,');
  });
  it('refuses a link that is not https', async () => {
    await expect(kit.renderCreditorRequest({ action_url: 'javascript:alert(1)' }, config)).rejects.toThrow();
  });
});

describe('a request to the main contact of a creditor without any account (question 351)', () => {
  it('carries the request and the references, nothing else of the debtor, and no link but those of the firm', async () => {
    const data = {
      recipient: { name: 'Bruno Contact' },
      request: { topic: 'Pièce manquante', text: 'Le bon de livraison <b>signé</b>,\nsvp.', reference: 'LGR-2026-00142', client_reference: 'CLI-08812' },
    };
    const { subject, html } = await kit.renderCreditorRequestContact(data, config);
    expect(subject).toBe('Une demande du cabinet sur votre dossier LGR-2026-00142');
    for (const said of ['Bonjour Bruno Contact,', 'Pièce manquante', 'LGR-2026-00142', 'votre référence : CLI-08812', `mailto:${config.collection_email}`])
      expect(html).toContain(said);
    expect(html).toContain('&lt;b&gt;signé&lt;/b&gt;');
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    await expect(`${subject}\n\n${html}`).toMatchFileSnapshot('__snapshots__/creditor-request-contact.html');
    const bare = (await kit.renderCreditorRequestContact({ request: { ...data.request, client_reference: undefined } }, config)).html;
    expect(bare).toContain('Bonjour,');
    expect(bare).not.toContain('votre référence');
  });
});

describe('a message of the form of the public site (26/12/2026)', () => {
  it('shows what the visitor wrote, escaped, says nothing of them in its subject, and does not ask not to answer', async () => {
    const contact = {
      title: 'message d’un débiteur',
      name: 'Marc <b>Lefèvre</b>',
      email: 'marc@exemple.fr',
      reason: 'Contester la somme',
      reference: 'LGR-2026-00142',
      received_at: '26 décembre 2026 à 10:00',
      message: 'Première ligne\n<script>alert(1)</script>',
    };
    const { subject, html } = await kit.renderContactMessage({ contact }, config);
    expect(subject).toBe('Site internet : message d’un débiteur');
    for (const said of ['Marc &lt;b&gt;Lefèvre&lt;/b&gt;', 'mailto:marc@exemple.fr', 'Contester la somme', 'LGR-2026-00142', '&lt;script&gt;'])
      expect(html).toContain(said);
    for (const absent of ['<script>alert', 'Société', 'Montant à recouvrer', 'merci de ne pas y répondre', '{{', 'undefined'])
      expect(html).not.toContain(absent);
    await expect(`${subject}\n\n${html}`).toMatchFileSnapshot('__snapshots__/contact-message.html');
  });
});

describe('the signature of a payment plan (question 449)', () => {
  it('sends the code in the body only, never in the subject, and no link', async () => {
    const { subject, html } = await kit.renderPlanSignatureCode({ code: '042917', minutes: 10, case: { reference: 'LGR-2026-00142' } }, config);
    expect(subject).toBe('Votre code de signature : dossier LGR-2026-00142');
    expect(subject).not.toContain('042917');
    expect(html).toContain('042917');
    expect(html).toContain('valable 10 minutes');
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    await expect(`${subject}\n\n${html}`).toMatchFileSnapshot('__snapshots__/plan-signature-code.html');
  });
  it('refuses a code that is not six digits', async () => {
    await expect(kit.renderPlanSignatureCode({ code: '12a', minutes: 10, case: { reference: 'LGR-2026-00142' } }, config)).rejects.toThrow();
  });
  it('confirms the signature, with the plan, the signer, the time and the name of the file joined', async () => {
    const { subject, html } = await kit.renderPlanSigned(
      {
        action_url: 'https://paiement.legarec.fr',
        case: { reference: 'LGR-2026-00142' },
        creditor: { name: 'Transports Bernard' },
        plan: { total: '1 200.00 €', count: 3, first_due: '05/01/2027' },
        signature: { signer: 'Marc Lefèvre', signed_at: '12/12/2026 à 10:42:17', channel_label: 'par SMS' },
        attachment_name: 'echeancier-signe.pdf',
      },
      config,
    );
    expect(subject).toBe('Échéancier signé : dossier LGR-2026-00142');
    for (const said of ['Marc Lefèvre', '12/12/2026 à 10:42:17', 'par SMS', '1 200.00 €', 'echeancier-signe.pdf', 'href="https://paiement.legarec.fr"'])
      expect(html).toContain(said);
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    await expect(`${subject}\n\n${html}`).toMatchFileSnapshot('__snapshots__/plan-signed.html');
  });
});

describe('automatic e-mails', () => {
  const collect = () => {
    const messages: AutomaticMessage[] = [];
    const send = (message: AutomaticMessage) => {
      messages.push(message);
      return Promise.resolve();
    };
    return { messages, service: new EmailsService(kit, { send }, () => Promise.resolve(config)) };
  };
  it('accepts replies on the three reminders only', async () => {
    const { messages, service } = collect();
    for (const name of AUTOMATIC_EMAILS) await service.send(name, 'x@exemple.fr', SAMPLES[name]);
    const withReply = AUTOMATIC_EMAILS.filter((_name, index) => messages[index]?.replyTo !== undefined);
    expect(withReply).toEqual(['reminder-1', 'reminder-2', 'reminder-3']);
    expect(messages.every((message) => message.from === AUTOMATIC_SENDER && (message.replyTo ?? SHARED_MAILBOX) === SHARED_MAILBOX)).toBe(true);
  });
  it('takes the role of an invitation from the labels of the application', async () => {
    const { messages, service } = collect();
    await service.inviteStaff('x@exemple.fr', 'CLAIMS_OFFICER', { inviter: 'Marie Dubreuil', invitation_url: 'https://espace.legarec.fr/activation/abc' });
    expect(messages[0]?.html).toContain('Gestionnaire de créances');
  });
});

describe('staff message', () => {
  const sender: StaffSender = {
    firstName: 'Camille',
    lastName: 'Laurent',
    role: 'COLLECTION_MANAGER',
    email: 'cl@legarec.fr',
    phone: '0187880298',
    extension: '101',
  };
  const input = {
    to: 'compta@exemple.fr',
    subject: 'Votre dossier',
    text: 'Bonjour,\n\nNous avons reçu 4 320,00 € le 14/11.\n\nMerci.',
    recipientIsDebtor: true,
    caseReference: 'LGR-2026-04812',
    creditorName: 'Matériaux Delta',
  };
  const make = (transport = { send: vi.fn(() => Promise.resolve()), appendToSent: vi.fn(() => Promise.resolve()) }, now?: () => number) => ({
    transport,
    service: new StaffMessagesService(kit, config, transport, now),
  });
  it.each([
    ['debtor', true],
    ['creditor', false],
  ] as const)('renders a message to a %s like its reference', async (name, recipientIsDebtor) => {
    const { html } = await make().service.build(sender, { ...input, recipientIsDebtor });
    await expect(html).toMatchFileSnapshot(`__snapshots__/staff-message-${name}.html`);
  });
  it('sends a table with its headers, its text escaped, and says it in the text part (22/12/2026)', async () => {
    const { html, text } = await make().service.build(sender, { ...input, text: 'Votre solde :\n\n| Facture | Montant |\n| F-1 <b> | 1 200 € |' });
    expect(html).toMatch(/<th[^>]*scope="col"[^>]*>Facture<\/th>/u);
    expect(html).toContain('F-1 &lt;b&gt;');
    expect(html.match(/<td[^>]*>1\u00a0200\u00a0€<\/td>|<td[^>]*>1&nbsp;200&nbsp;€<\/td>|<td[^>]*>1&#xA0;200&#xA0;€<\/td>/u)).not.toBeNull();
    for (const word of ['F-1', '200']) expect(text).toContain(word);
  });
  it('reminds the legal text to debtors only, and shows each item once', async () => {
    const { service } = make();
    for (const recipientIsDebtor of [true, false]) {
      const { html } = await service.build(sender, { ...input, recipientIsDebtor });
      expect(html.includes('L111-8')).toBe(recipientIsDebtor);
      expect(html).toContain('Vous pouvez répondre directement');
      expect(count(html, 'LGR-2026-04812')).toBe(1);
      expect(count(html, '[SIREN]')).toBe(1);
    }
  });
  it('escapes the typed text', async () => {
    const { html } = await make().service.build(sender, { ...input, text: '<script>alert(1)</script>' });
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script');
  });
  it('shows the role and the extension only when they are known', async () => {
    const { service } = make();
    const full = (await service.build(sender, input)).html;
    expect(full).toContain('Responsable du recouvrement');
    expect(full).toContain('poste 101');
    expect(full).toContain('tel:+33187880298,101');
    expect(full).toContain('href="mailto:cl@legarec.fr"');
    // Neither picture nor site in what is sent (26/12/2026, requests of the user).
    expect(full).not.toMatch(/<img|www\.legarec\.fr/u);
    const bare = (await service.build({ ...sender, role: null, extension: null, phone: null }, input)).html;
    expect(bare).not.toContain('Responsable du recouvrement');
    expect(bare).not.toContain('poste');
    expect(bare).toContain('tel:+33187880298');
  });
  it('sends from the employee’s mailbox without any replyTo, then copies it to the sent items', async () => {
    const { service, transport } = make();
    const { copied, ...message } = await service.send(sender, input);
    expect(copied).toBe(true);
    expect(message.from).toBe('"Camille LAURENT" <cl@legarec.fr>');
    expect(message).not.toHaveProperty('replyTo');
    expect(transport.send).toHaveBeenCalledWith('cl@legarec.fr', message);
    expect(transport.appendToSent).toHaveBeenCalledWith('cl@legarec.fr', message);
  });
  it('never writes from the shared mailbox', async () => {
    const { service, transport } = make();
    await expect(service.send({ ...sender, email: SHARED_MAILBOX }, input)).rejects.toThrow(SharedMailboxIsReceiveOnly);
    expect(transport.send).not.toHaveBeenCalled();
  });
  it('stops before the hourly quota, per mailbox', async () => {
    let time = 0;
    const { service, transport } = make(undefined, () => time);
    for (let index = 0; index < HOURLY_QUOTA; index += 1) await service.send(sender, input);
    await expect(service.send(sender, input)).rejects.toThrow(QuotaExceeded);
    expect(transport.send).toHaveBeenCalledTimes(HOURLY_QUOTA);
    expect(service.remaining('hb@legarec.fr')).toBe(HOURLY_QUOTA);
    time = 3_600_000;
    expect(service.remaining(sender.email)).toBe(HOURLY_QUOTA);
  });
  it('surfaces an OVH failure, without any fallback', async () => {
    const { service, transport } = make({ send: vi.fn(() => Promise.reject(new Error('535'))), appendToSent: vi.fn(() => Promise.resolve()) });
    await expect(service.send(sender, input)).rejects.toThrow('535');
    expect(transport.appendToSent).not.toHaveBeenCalled();
    expect(service.remaining(sender.email)).toBe(HOURLY_QUOTA);
  });
  it('splits paragraphs at blank lines and protects amounts', () => {
    expect(toBlocks('[12 000 €](https://x.fr/a)')).toEqual([{ paragraph: [{ text: '12\u00a0000\u00a0€', href: 'https://x.fr/a' }] }]);
    expect(toBlocks('A\r\n\r\n4 320,00 €\n \n\nB')).toEqual([
      { paragraph: [{ text: 'A' }] },
      { paragraph: [{ text: '4 320,00 €' }] },
      { paragraph: [{ text: 'B' }] },
    ]);
  });
  it('renders bold, italic and lists from the marks of the text, every word escaped', async () => {
    const text = 'Le solde est de **4 320,00 €**, *à régler* avant le 05/12.\n\n- F-2026-0712\n- **<b>F-2026-0713</b>**\n\n1. Virement\n2. Chèque';
    const { html } = await make().service.build(sender, { ...input, text });
    expect(html).toContain('<strong>4 320,00 €</strong>');
    expect(html).toContain('<em>à régler</em>');
    expect(count(html, '<li ')).toBe(4);
    expect(html).toMatch(/<ul [^>]*><li [^>]*>F-2026-0712<\/li><li [^>]*><strong>&lt;b&gt;F-2026-0713&lt;\/b&gt;<\/strong><\/li><\/ul>/u);
    expect(html).toMatch(/<ol [^>]*><li [^>]*>Virement<\/li><li [^>]*>Chèque<\/li><\/ol>/u);
    expect(html).not.toContain('<b>');
  });
});

it('reads the configuration from the settings of the firm, what it has not typed staying between brackets', () => {
  const values = (changed: Record<string, string>) =>
    ({ text: (_scope: string, section: string, field: string) => changed[`${section}.${field}`] ?? '[À COMPLÉTER]' }) as unknown as SettingValues;
  const portals = { DEBTOR_PORTAL_URL: 'https://paiement.legarec.fr' };
  const known = { 'cabinet.phone': '01 87 88 02 98', 'cabinet.iban': 'GB82 WEST 1234 5698 7654 32', 'regles.duration': '6 mois' };
  expect(emailConfigOf(values(known), portals)).toMatchObject({
    phone: '01 87 88 02 98',
    phone_href: '+33187880298',
    iban: 'GB82 WEST 1234 5698 7654 32',
    firm_siren: '[À COMPLÉTER]',
    plan_approval_threshold: '6 mois',
    portal_label: 'paiement.legarec.fr',
  });
  expect(emailConfigOf(values(known), portals).logo_url).toBeUndefined();
  expect(() => emailConfigOf(values({ ...known, 'cabinet.phone': 'bientôt' }), portals)).toThrow();
});
