import { MANDATORY_BLOCKS, MERGE_FIELDS, withCentsMark } from '@legarec/contracts';
import { Carte, EtatListe, PageHeader, Tableau, Toolbar } from '@legarec/ui';
import { useState } from 'react';
import layout from '@legarec/ui/layout.module.css';
import { matches } from '../../shared/listState';

/**
 * What Handlebars reads besides the fields (13/12/2026): the conditions and lists `checkTemplate` accepts, nothing else (no
 * helper with parameters: the values arrive formatted).
 */
const LOGIC = [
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

export function MergeFieldsPage() {
  const [query, setQuery] = useState('');
  const rows = MERGE_FIELDS.filter((item) => matches(query, item.code, item.label, item.group));
  const groups = [...new Set(rows.map((item) => item.group))];
  return (
    <>
      <PageHeader title="Champs de fusion" description="À écrire entre deux accolades dans les fichiers des modèles, par exemple {{debiteur.raison_sociale}}" />
      <Toolbar label="Recherche" placeholder="Champ, description…" query={query} onQuery={setQuery} />
      {groups.length === 0 && (
        <div className={layout.card}>
          <EtatListe kind="noresult" onAction={() => setQuery('')} />
        </div>
      )}
      {groups.map((group) => (
        <Carte key={group} title={group} padding="none">
          <Tableau
            caption={group}
            hideCaption
            bordered={false}
            rows={rows.filter((item) => item.group === group)}
            rowId={(row) => row.code}
            columns={[
              { key: 'code', label: 'Champ', render: (row) => <code>{`{{${row.code}}}`}</code> },
              { key: 'label', label: 'Description', render: (row) => row.label },
              // An amount of the example as the firm writes it (« Séparateur des centimes », 14/12/2026).
              { key: 'example', label: 'Exemple', render: (row) => withCentsMark(row.example) },
              { key: 'scope', label: 'Utilisable dans', render: (row) => row.scope },
            ]}
          />
        </Carte>
      ))}
      <Carte
        title="Conditions et listes"
        description="Les modèles sont lus par Handlebars, de l’aperçu à l’envoi. En plus des champs, ces trois formes sont acceptées ; toute autre est refusée à l’import."
        padding="none"
      >
        <Tableau
          caption="Conditions et listes"
          hideCaption
          bordered={false}
          rows={[...LOGIC]}
          rowId={(row) => row.code}
          columns={[
            { key: 'code', label: 'Forme', render: (row) => <code>{row.code}</code> },
            { key: 'usage', label: 'Effet', render: (row) => row.usage },
            { key: 'example', label: 'Exemple', render: (row) => <code>{row.example}</code> },
          ]}
        />
      </Carte>
      <Carte title="Blocs imposés" padding="none">
        <Tableau
          caption="Blocs imposés"
          hideCaption
          bordered={false}
          rows={[...MANDATORY_BLOCKS]}
          rowId={(row) => row.code}
          columns={[
            { key: 'code', label: 'Bloc', render: (row) => <code>{`{{> ${row.code}}}`}</code> },
            { key: 'usedIn', label: 'Obligatoire dans', render: (row) => row.usedIn },
            { key: 'content', label: 'Contenu', render: (row) => row.content },
          ]}
        />
      </Carte>
    </>
  );
}
