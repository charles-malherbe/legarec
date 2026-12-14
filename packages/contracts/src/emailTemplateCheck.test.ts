import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkEmailTemplate, emailFields } from './emailTemplateCheck';
import { ADDITION_SUBJECTS, emailFile, isEditableEmail, REMINDER_EMAILS, SECURITY_EMAILS, splitEmailFile, TRANSACTIONAL_EMAILS } from './transactionalEmails';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '../../../apps/api/templates/emails');
const SUBJECTS = JSON.parse(readFileSync(join(KIT, 'subjects.json'), 'utf8')) as Record<string, string>;
/** The file the firm downloads: the subject on the first line, then the body of the kit, unchanged. */
const kitFile = (id: string) => emailFile(SUBJECTS[id] ?? ADDITION_SUBJECTS[id]!, readFileSync(join(KIT, 'templates', `${id}.hbs`), 'utf8'));
const errorsOf = (id: string, source: string) =>
  checkEmailTemplate(id, source)
    .checks.filter((check) => check.level === 'ERROR')
    .map((check) => `${check.label} ${check.detail}`.trim());
const RECEIPT = () => kitFile('receipt');

describe('the checks of an e-mail imported by the firm (lot H3)', () => {
  it('accept every file of the kit as it is, reminders included', () => {
    for (const id of [...TRANSACTIONAL_EMAILS.map((item) => item.id), ...REMINDER_EMAILS]) expect(errorsOf(id, kitFile(id)), id).toEqual([]);
  });

  it('keep the e-mails of security out of reach', () => {
    expect(SECURITY_EMAILS.every((id) => !isEditableEmail(id))).toBe(true);
    expect(isEditableEmail('receipt')).toBe(true);
    expect(isEditableEmail('reminder-1')).toBe(false);
    expect(isEditableEmail('inconnu')).toBe(false);
  });

  it('read the subject on the first line, and one line only', () => {
    expect(splitEmailFile('{{!-- Objet : Dossier {{case.reference}} soldé --}}\n<p>x</p>')).toEqual({
      subject: 'Dossier {{case.reference}} soldé',
      body: '<p>x</p>',
    });
    expect(errorsOf('receipt', RECEIPT().replace(/^\{\{!--[^\n]*\n/u, ''))).toContain(
      'Objet absent La première ligne du fichier donne l’objet : {{!-- Objet : … --}}',
    );
    expect(errorsOf('receipt', RECEIPT().replace('Objet : Quittance', 'Objet : Quittance\nde règlement'))).toContain(
      'Objet sur plusieurs lignes L’objet tient sur une seule ligne',
    );
  });

  it('refuse a field the e-mail is not given, and name those it is', () => {
    expect(errorsOf('receipt', RECEIPT().replace('{{payment.amount}}', '{{payment.montant}}'))[0]).toMatch(
      /^Champ inconnu, ligne \d+ \{\{payment\.montant\}\}/u,
    );
    expect(errorsOf('receipt', RECEIPT().replace('reçu --}}', '{{debtor.name}} --}}'))).toContain(
      'Champ inconnu, ligne 1 {{debtor.name}} : ce champ n’existe pas pour cet e-mail',
    );
    expect(emailFields('payment-plan-decision')).toContain('plan.installments[].due_date');
    expect(emailFields('receipt')).not.toContain('config.iban');
    expect(errorsOf('receipt', RECEIPT().replace('{{payment.amount}}', '{{config.iban}}'))).toEqual([]);
  });

  it('keep the access code in the body of the reminders, never in a subject nor another e-mail', () => {
    expect(errorsOf('receipt', RECEIPT().replace('{{payment.amount}}', '{{case.access_code}}'))[0]).toMatch(
      /^Champ inconnu, ligne \d+ \{\{case\.access_code\}\}/u,
    );
    const reminder = kitFile('reminder-1');
    expect(errorsOf('reminder-1', reminder.replace('{{case.reference}}', '{{case.access_code}}'))).toEqual([]);
    expect(errorsOf('reminder-1', reminder.replace(/^\{\{!-- Objet : /u, '{{!-- Objet : {{case.access_code}} '))).toContain(
      'Code d’accès interdit dans l’objet Le code d’accès n’est permis que dans le texte des relances par e-mail, jamais dans l’objet',
    );
    expect(emailFields('receipt')).not.toContain('case.access_code');
    expect(emailFields('reminder-1')).toContain('case.access_code');
  });

  it('ask for the layout of the kit around the message', () => {
    const bare = RECEIPT().replace('{{#> layout}}', '').replace('{{/layout}}', '');
    expect(errorsOf('receipt', bare)).toContain('Gabarit commun absent {{#> layout}} … {{/layout}} entoure le message une fois, hors de toute condition');
    expect(errorsOf('receipt', RECEIPT().replace('{{#*inline "content"}}', '{{#*inline "contenu"}}'))[0]).toMatch(/^Bloc inconnu/u);
    // « Merci de ne pas y répondre » stays, but where the kit itself replaces it.
    expect(errorsOf('receipt', RECEIPT().replace('{{/layout}}', '{{#*inline "mentions"}}<p>Répondez-nous.</p>{{/inline}}{{/layout}}'))[0]).toMatch(
      /^Bloc inconnu/u,
    );
  });

  it('run nothing and fetch nothing, as for a letter', () => {
    const content = '{{#*inline "content"}}';
    for (const added of [
      '<script>alert(1)</script>',
      '<img src="https://ailleurs.example/pixel.gif">',
      '<a href="https://ailleurs.example">Lien</a>',
      '<p onclick="x()">x</p>',
      '<p style="background:url(https://ailleurs.example/x.png)">x</p>',
      '<a href="{{case.reference}}">x</a>',
      '<p title="{{case.reference}}">x</p>',
      '{{{case.reference}}}',
      '{{> en_tete}}',
      '{{#*inline "accent"}}red;background:url(x){{/inline}}',
      '{{!-- <script>alert(1)</script> --}}',
    ])
      expect(errorsOf('receipt', RECEIPT().replace(content, `${content}${added}`)), added).not.toEqual([]);
    // The links of the kit: a whole link, the telephone and an address of the firm.
    expect(errorsOf('receipt', RECEIPT().replace(content, `${content}<p><a href="mailto:{{config.collection_email}}" target="_blank">écrire</a></p>`))).toEqual(
      [],
    );
  });
});
