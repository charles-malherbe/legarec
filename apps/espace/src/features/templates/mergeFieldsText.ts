import { MERGE_FIELDS, withCentsMark } from '@legarec/contracts';

/**
 * The fields the firm writes in its templates (15/12/2026, end of Handlebars): those of a list (the invoices of a claim, the
 * lines of an invoice) are printed by Legarec, never written.
 */
export const WRITTEN_FIELDS = MERGE_FIELDS.filter((field) => !('list' in field && field.list) && field.code !== 'lignes');

/** How a template is written (15/12/2026): plain text, its fields between braces; the rest is Legarec's. */
export const WRITING_RULES = [
  'Texte simple, partie par partie : ni HTML, ni condition, ni boucle.',
  'Une ligne vide sépare deux paragraphes.',
  'La mise en page, le détail des factures, les lignes d’une facture et les mentions imposées sont ajoutés par Legarec.',
  'Dans le fichier texte d’un modèle, chaque partie commence par son titre « ## … » : gardez ces titres tels quels.',
] as const;

/**
 * The whole list of Champs de fusion as a plain text file (14/12/2026, « Fichier format texte » for
 * Paramètres › Champs de fusion): to keep beside the template files while writing them. The fields by group, then how a
 * template is written; the amounts of the examples as the firm writes them. Windows line ends, so that every editor of the
 * firm reads it.
 */
export function mergeFieldsText(): string {
  const lines: string[] = [
    'Legarec · Champs de fusion des modèles',
    'À écrire entre deux accolades dans le texte des modèles (.txt), par exemple {{debiteur.raison_sociale}}.',
  ];
  for (const group of [...new Set(WRITTEN_FIELDS.map((item) => item.group))]) {
    lines.push('', `== ${group} ==`, '');
    for (const item of WRITTEN_FIELDS.filter((field) => field.group === group)) {
      lines.push(`{{${item.code}}}`, `    ${item.label}`, `    Exemple : ${withCentsMark(item.example)}`, `    Utilisable dans : ${item.scope}`);
    }
  }
  lines.push('', '== Écriture des modèles ==', '', ...WRITING_RULES.map((rule) => `- ${rule}`));
  return `${lines.join('\r\n')}\r\n`;
}
