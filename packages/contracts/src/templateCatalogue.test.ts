import { describe, expect, it } from 'vitest';
import { LIST_FIELDS, MERGE_FIELD_CODES } from './mergeFields';
import { billingSample, sourceOf, TEMPLATE_CATALOGUE, TEMPLATE_SAMPLES } from './templateCatalogue';
import { checkTemplate } from './templateCheck';
import { simulatedRender } from './templateRender';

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
  expect(proposal?.body).toMatch(/signez-le en ligne sur \{\{paiement\.lien\}\}/u);
});

describe('the templates of Facturation (13/12/2026)', () => {
  const invoice = { kind: 'INVOICE', category: 'BILLING', isReminder: false, block: 'mentions_facture' } as const;
  const contract = { kind: 'CONTRACT', category: 'BILLING', isReminder: false, block: 'en_tete' } as const;
  const lines =
    '<table>{{#each lignes}}<tr><td>{{designation}}</td><td>{{detail}}</td><td>{{montant_ht}}</td><td>{{tva}}</td><td>{{montant_ttc}}</td></tr>{{/each}}</table>';
  const good = `{{> en_tete}}<p>{{document.numero}} {{client.nom}}</p>${lines}{{> mentions_facture}}`;
  const failures = (template: Parameters<typeof checkTemplate>[0], source: string) =>
    checkTemplate(template, source)
      .checks.filter((item) => item.level === 'ERROR')
      .map((item) => `${item.label} — ${item.detail}`);

  it('reads the fields of a line in the loop over the lines alone', () => {
    expect(checkTemplate(invoice, good).accepted).toBe(true);
    expect(LIST_FIELDS.lignes).toEqual(['designation', 'detail', 'montant_ht', 'tva', 'montant_ttc']);
    expect(MERGE_FIELD_CODES).toContain('lignes');
    expect(MERGE_FIELD_CODES).not.toContain('designation');
    expect(failures(invoice, `${good}<p>{{montant_ttc}}</p>`)).toEqual([
      'Champ de liste hors de sa boucle, ligne 1 — {{montant_ttc}} s’écrit entre {{#each lignes}} et {{/each}}',
    ]);
    expect(failures(invoice, good.replace('{{designation}}', '{{client.nom}}'))[0]).toMatch(/^Champ hors de la liste, ligne 1 — Entre \{\{#each lignes\}\}/u);
    expect(failures(invoice, `${good}<p>{{lignes}}</p>`)[0]).toMatch(/^Liste écrite comme un champ/u);
    // A field of the document from inside the loop, with @root (14/12/2026); checked as if written outside it.
    expect(failures(invoice, good.replace('{{designation}}', '{{client.nom}}'))[0]).toMatch(/écrivez \{\{@root\.client\.nom\}\}/u);
    expect(checkTemplate(invoice, good.replace('{{designation}}', '{{designation}} {{@root.client.nom}}')).accepted).toBe(true);
    expect(failures(invoice, good.replace('{{designation}}', '{{@root.designation}}'))[0]).toMatch(/^Champ inconnu/u);
    expect(failures(invoice, good.replace('{{designation}}', '{{@root.debiteur.raison_sociale}}'))[0]).toMatch(/^Champ du recouvrement/u);
    // Its {{else}}, for a list without lines, reads the fields around it.
    expect(checkTemplate(invoice, good.replace('{{/each}}', '{{else}}<tr><td>{{document.numero}}</td></tr>{{/each}}')).accepted).toBe(true);
    // In a loop, a condition on a field of the line.
    expect(checkTemplate(invoice, good.replace('<td>{{detail}}</td>', '<td>{{#if detail}}{{detail}}{{/if}}</td>')).accepted).toBe(true);
  });

  it('requires the header and the mentions of an invoice, the header of a contract, and refuses the blocks of the recovery', () => {
    expect(failures(invoice, good.replace('{{> mentions_facture}}', ''))).toEqual([
      'Bloc imposé absent — {{> mentions_facture}} doit figurer dans le fichier, hors de toute condition',
    ]);
    expect(failures(invoice, good.replace('{{> en_tete}}', ''))).toEqual([
      'Bloc imposé absent — {{> en_tete}} doit figurer dans le fichier, hors de toute condition',
    ]);
    expect(failures(invoice, good.replace('{{> mentions_facture}}', '{{#if client.siren}}{{> mentions_facture}}{{/if}}'))).toHaveLength(1);
    expect(checkTemplate(contract, `{{> en_tete}}<p>{{commission.taux}} {{contrat.preavis}}</p>`).accepted).toBe(true);
    expect(failures(contract, `{{> en_tete}}{{> mentions_recouvrement}}`)).toEqual(['Bloc non prévu pour ce modèle, ligne 1 — {{> mentions_recouvrement}}']);
    // A field of the recovery would print empty on an invoice.
    expect(failures(invoice, `${good}<p>{{debiteur.raison_sociale}}</p>`)).toEqual([
      'Champ du recouvrement, ligne 1 — {{debiteur.raison_sociale}} n’a pas de valeur dans une facture, un devis ou un contrat',
    ]);
  });

  it('accepts the files of the catalogue, and the simulation fills their lines', () => {
    for (const item of TEMPLATE_CATALOGUE.filter((entry) => entry.category === 'BILLING')) {
      expect(checkTemplate({ ...item, block: item.kind === 'CONTRACT' ? 'en_tete' : 'mentions_facture' }, sourceOf(item)).accepted, item.id).toBe(true);
      const sample = billingSample(item);
      const values = { ...TEMPLATE_SAMPLES[0]!.values, ...sample.values };
      const shown = simulatedRender(item.kind, sourceOf(item), item.name, values, true, { lignes: sample.lignes });
      expect(shown.html.replace(/<[^>]*>/gu, ''), item.id).not.toContain('{{');
      if (item.kind === 'INVOICE') expect(shown.html, item.id).toContain('<mark class="champ" title="{{designation}}">');
    }
  });
});
