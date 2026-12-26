import { withCentsMark } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { mergeFieldsText, WRITING_RULES, WRITTEN_FIELDS } from '../../../../espace/src/features/templates/mergeFieldsText';
import { BlockView } from '../../features/help/Blocks';
import { shareFile } from '../../lib/files';
import { matches } from '../../lib/text';
import { FormPage } from '../../ui/FormPage';
import { Button, Card, Empty, SearchField, Txt } from '../../ui/kit';
import { Even } from '../../ui/even';

/** The list of the web portal, its own file: the fields, then how a template is written. */
export default function MergeFields() {
  const [query, setQuery] = useState('');
  const rows = WRITTEN_FIELDS.filter((item) => matches(query, `${item.code} ${item.label} ${item.group}`));
  return (
    <FormPage>
      <View>
        <Txt kind="title">Champs de fusion</Txt>
        <Txt kind="small">Les champs à placer dans vos modèles</Txt>
      </View>
      <SearchField value={query} onChange={setQuery} placeholder="Champ, description…" />
      {rows.length === 0 && <Empty title="Aucun résultat" text="Aucun champ ne correspond à cette recherche." icon="search" />}
      {[...new Set(rows.map((item) => item.group))].map((group) => (
        <Card key={group} title={group}>
          {rows
            .filter((item) => item.group === group)
            .map((row) => (
              <Even key={row.code}>
                <Txt kind="strong" selectable>{`{{${row.code}}}`}</Txt>
                <Txt>{row.label}</Txt>
                <Txt kind="small">{`Exemple : ${withCentsMark(row.example)}`}</Txt>
                <Txt kind="small">{`Utilisable dans : ${row.scope}`}</Txt>
              </Even>
            ))}
        </Card>
      ))}
      <Card title="Écriture des modèles">
        <BlockView block={{ kind: 'list', items: [...WRITING_RULES] }} />
        <Button
          look="secondary"
          label="Télécharger la liste (.txt)"
          onPress={() => void shareFile('champs-de-fusion.txt', 'text/plain', `\uFEFF${mergeFieldsText()}`)}
        />
      </Card>
    </FormPage>
  );
}
