import { describe, expect, it } from 'vitest';
import { checkTextTemplate, fieldsOf, fill, paragraphsOf, readTemplateFile, writeTemplateFile, type TextTemplateSpec } from './textTemplate';

const LETTER: TextTemplateSpec = {
  zones: [
    { name: 'objet', label: 'Objet', max: 200, singleLine: true },
    { name: 'corps', label: 'Corps', max: 6000, accessCode: true, required: ['dossier.premier_courrier_reference'] },
  ],
  fields: ['dossier.reference', 'dossier.premier_courrier_reference', 'debiteur.raison_sociale', 'debiteur.code_acces'],
  accessCodeFields: ['debiteur.code_acces'],
  collection: true,
};
const good = {
  objet: 'Relance {{dossier.reference}}',
  corps: 'Madame, Monsieur,\n\nNotre courrier {{dossier.premier_courrier_reference}} est resté sans réponse.\nCode : {{debiteur.code_acces}}',
};
const errors = (zones: Record<string, string>, spec = LETTER) =>
  checkTextTemplate(spec, zones)
    .checks.filter((check) => check.level === 'ERROR')
    .map((check) => `${check.label} | ${check.detail}`);

describe('the « texte à champs » (text templates)', () => {
  it('names its fields, splits its paragraphs and fills them as plain text', () => {
    expect(fieldsOf(good.corps)).toEqual(['dossier.premier_courrier_reference', 'debiteur.code_acces']);
    expect(paragraphsOf('Un\nsuite\n\n  \n\nDeux\r\n\r\nTrois')).toEqual(['Un\nsuite', 'Deux', 'Trois']);
    expect(fill('Dossier {{ dossier.reference }} de {{debiteur.raison_sociale}}', { 'dossier.reference': 'LGR-1' })).toEqual({
      text: 'Dossier LGR-1 de ',
      missing: ['debiteur.raison_sociale'],
    });
    // A value is never read again as a field or as markup: React escapes it where it is shown.
    expect(fill('{{a}}', { a: '{{b}} <b>' }).text).toBe('{{b}} <b>');
  });

  it('accepts a text that names known fields where they may be', () => {
    const report = checkTextTemplate(LETTER, good);
    expect(report.accepted).toBe(true);
    expect(report.fields.sort()).toEqual(['debiteur.code_acces', 'dossier.premier_courrier_reference', 'dossier.reference']);
  });

  it('refuses HTML, conditions, unknown fields, the access code out of place and an absent required field', () => {
    expect(errors({ ...good, corps: `${good.corps}\n<p>texte</p>` })).toEqual([
      'HTML dans « Corps », ligne 5 | Le texte ne contient pas de HTML : la mise en page est faite par Legarec',
    ]);
    expect(errors({ ...good, corps: `${good.corps}\n{{#if dossier.reference}}x{{/if}}` })[0]).toMatch(/^Écriture non acceptée dans « Corps », ligne 5/u);
    expect(errors({ ...good, objet: 'Relance {{dossier.referense}}' })).toEqual([
      'Champ inconnu dans « Objet », ligne 1 | {{dossier.referense}} : vouliez-vous dire {{dossier.reference}} ?',
    ]);
    expect(errors({ ...good, objet: 'Code {{debiteur.code_acces}}' })).toEqual([
      'Code d’accès non autorisé dans « Objet », ligne 1 | {{debiteur.code_acces}} ne s’écrit pas dans « Objet »',
    ]);
    expect(errors({ ...good, corps: 'Madame, Monsieur.' })).toEqual(['Champ obligatoire absent de « Corps » | {{dossier.premier_courrier_reference}}']);
    expect(errors({ ...good, objet: 'Un\nDeux' })).toEqual(['« Objet » sur plusieurs lignes | Écrivez-la sur une seule ligne']);
    expect(errors({ ...good, corps: '{{dossier.reference' })).toContain(
      'Champ mal fermé dans « Corps », ligne 1 | Un champ s’écrit entre {{ et }}, sur une seule ligne',
    );
    expect(errors({ ...good, corps: '' })).toEqual(['« Corps » vide | Écrivez le texte de cette partie']);
    expect(errors({ ...good, signature: 'x' })).toEqual(['Partie inconnue | « signature » : ce modèle ne l’a pas']);
  });

  it('warns of a bailiff’s word in the recovery, and measures a text message', () => {
    expect(checkTextTemplate(LETTER, { ...good, corps: `${good.corps}\nAvant toute sommation.` }).checks).toContainEqual({
      level: 'WARNING',
      label: 'Vocabulaire de procédure',
      detail: 'sommation : un recouvrement amiable n’emploie pas les mots d’une procédure',
    });
    const sms: TextTemplateSpec = { zones: [{ name: 'texte', label: 'Texte', max: 1600 }], fields: ['dossier.reference'], sms: true };
    expect(checkTextTemplate(sms, { texte: 'Dossier {{dossier.reference}} : prêt.' }).checks[0]).toEqual({
      level: 'WARNING',
      label: 'SMS limité à 70 caractères',
      detail: 'Caractères en cause : ê',
    });
    expect(errors({ texte: 'x'.repeat(1601) }, sms)).toContain('« Texte » trop longue | 1601 caractères pour 1600 au plus');
  });

  it('writes a file of sections and reads it back', () => {
    const file = writeTemplateFile(good, LETTER);
    expect(file).toBe(`## objet\n${good.objet}\n\n## corps\n${good.corps}\n`);
    expect(readTemplateFile(`\uFEFF${file.replace(/\n/gu, '\r\n')}`)).toEqual(good);
    expect(readTemplateFile('Madame, Monsieur')).toBeNull();
  });
});
