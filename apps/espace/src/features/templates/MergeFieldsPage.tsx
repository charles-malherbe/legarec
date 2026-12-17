import { withCentsMark } from '@legarec/contracts';
import { saveFile } from '@legarec/platform';
import { Carte, EtatListe, PageHeader, Tableau, Toolbar } from '@legarec/ui';
import { useState } from 'react';
import layout from '@legarec/ui/layout.module.css';
import { matches } from '../../shared/listState';
import { mergeFieldsText, WRITING_RULES, WRITTEN_FIELDS } from './mergeFieldsText';

export function MergeFieldsPage() {
  const [query, setQuery] = useState('');
  const rows = WRITTEN_FIELDS.filter((item) => matches(query, item.code, item.label, item.group));
  const groups = [...new Set(rows.map((item) => item.group))];
  return (
    <>
      <PageHeader
        title="Champs de fusion"
        description="À écrire entre deux accolades dans le texte des modèles, par exemple {{debiteur.raison_sociale}}"
        actions={[
          {
            label: 'Télécharger la liste (.txt)',
            icon: 'download',
            // The whole list, whatever is searched: a file to keep beside the templates (14/12/2026).
            onPress: () => saveFile(new Blob(['\ufeff', mergeFieldsText()], { type: 'text/plain;charset=utf-8' }), 'champs-de-fusion.txt'),
          },
        ]}
      />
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
      <Carte title="Écriture des modèles">
        <ul className={layout.body}>
          {WRITING_RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </Carte>
    </>
  );
}
