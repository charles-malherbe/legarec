import { MANDATORY_BLOCKS, MERGE_FIELDS, withCentsMark } from '@legarec/contracts';

/** What Handlebars reads besides the fields (13/12/2026): the conditions and lists `checkTemplate` accepts, nothing else. */
export const LOGIC = [
  {
    code: '{{#if debiteur.siret}}…{{else}}…{{/if}}',
    usage: 'Écrit le premier texte si le champ a une valeur, sinon le second (« {{else}} » est facultatif).',
    example: '{{#if debiteur.siret}}SIRET {{debiteur.siret}}{{else}}Particulier{{/if}}',
  },
  {
    code: '{{#unless paiement.lien}}…{{/unless}}',
    usage: 'Écrit le texte seulement si le champ est vide.',
    example: '{{#unless paiement.lien}}Réglez par chèque ou par virement.{{/unless}}',
  },
  {
    code: '{{#each creance.factures}}…{{/each}}',
    usage: 'Répète le texte pour chaque élément d’une liste ; dedans, les champs de l’élément.',
    example: '{{#each creance.factures}}Facture {{facture.numero}} du {{facture.date}} : {{facture.montant}}{{/each}}',
  },
] as const;

/**
 * The whole list of Champs de fusion as a plain text file (14/12/2026, « Fichier format texte » for
 * Paramètres › Champs de fusion): to keep beside the template files while writing them. The fields by group, then the
 * conditions and lists, then the blocks; the amounts of the examples as the firm writes them. Windows line ends, so that
 * every editor of the firm reads it.
 */
export function mergeFieldsText(): string {
  const lines: string[] = [
    'Legarec · Champs de fusion des modèles',
    'À écrire entre deux accolades dans les fichiers des modèles (.hbs), par exemple {{debiteur.raison_sociale}}.',
  ];
  for (const group of [...new Set(MERGE_FIELDS.map((item) => item.group))]) {
    lines.push('', `== ${group} ==`, '');
    for (const item of MERGE_FIELDS.filter((field) => field.group === group)) {
      lines.push(`{{${item.code}}}`, `    ${item.label}`, `    Exemple : ${withCentsMark(item.example)}`, `    Utilisable dans : ${item.scope}`);
    }
  }
  lines.push(
    '',
    '== Conditions et listes ==',
    '',
    'Les modèles sont lus par Handlebars, de l’aperçu à l’envoi. En plus des champs, ces trois formes sont acceptées ; toute autre est refusée à l’import.',
    '',
  );
  for (const item of LOGIC) lines.push(item.code, `    ${item.usage}`, `    Exemple : ${item.example}`);
  lines.push('', '== Blocs imposés ==', '');
  for (const item of MANDATORY_BLOCKS) lines.push(`{{> ${item.code}}}`, `    Obligatoire dans : ${item.usedIn}`, `    Contenu : ${item.content}`);
  return `${lines.join('\r\n')}\r\n`;
}
