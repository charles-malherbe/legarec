import type { SettingTable } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { toCsv } from '../../../../espace/src/shared/csv';
import { shareFile } from '../../lib/files';
import { Select } from '../../ui/forms';
import { useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Empty, Row, Txt } from '../../ui/kit';
import { AUDIT_KINDS, auditRows, cellText, peopleOf } from './audit';
import { toneOf } from './Fields';

/** One line of a table, as a sheet: its first cell in bold, each other one under the name of its column. */
function Line({ columns, cells, last }: { columns: string[]; cells: SettingTable['rows'][number]; last: boolean }) {
  return (
    <Row last={last}>
      <View style={[css.grow, { gap: 4 }]}>
        {cells.map((cell, index) =>
          index === 0 ? (
            <Txt key={index} kind="strong">
              {cellText(cell)}
            </Txt>
          ) : cell === '' ? null : typeof cell === 'string' ? (
            <Txt key={index} kind="small" color="text-2">
              {`${columns[index]} : ${cell}`}
            </Txt>
          ) : (
            <Badge key={index} label={cell.text} tone={toneOf(cell.tone)} />
          ),
        )}
      </View>
    </Row>
  );
}
const Lines = ({ table, rows }: { table: SettingTable; rows: SettingTable['rows'] }) => (
  <View>
    {rows.map((cells, index) => (
      <Line key={index} columns={table.columns} cells={cells} last={index === rows.length - 1} />
    ))}
  </View>
);

export const StaticTable = ({ table }: { table: SettingTable }) => (
  <Card title={table.title}>
    {!!table.description && <Txt kind="small">{table.description}</Txt>}
    <Lines table={table} rows={table.rows} />
  </Card>
);

const STEP = 25;
/** The 500 latest actions, 25 by 25 (13/12/2026); the export takes every line of the filter. */
export function AuditTable({ table }: { table: SettingTable }) {
  const toast = useToast();
  const [who, setWho] = useState('');
  const [kind, setKind] = useState('');
  const [shown, setShown] = useState(STEP);
  const rows = auditRows(table, who, kind);
  const filter = (set: (value: string) => void) => (value: string) => {
    set(value);
    setShown(STEP);
  };
  const csv = async () => {
    try {
      const lines = toCsv(
        table.columns,
        rows.map((row) => row.map(cellText)),
      );
      await shareFile('journal-audit.csv', 'text/csv', `\uFEFF${lines}`);
    } catch {
      toast({ tone: 'danger', message: 'L’export n’a pas pu être préparé. Réessayez dans un instant.' });
    }
  };
  return (
    <Card title={table.title}>
      <Txt kind="small">{table.description}</Txt>
      <Select
        label="Filtrer par utilisateur"
        value={who}
        options={[{ value: '', label: 'Tous les utilisateurs' }, ...peopleOf(table).map((value) => ({ value, label: value }))]}
        onChange={filter(setWho)}
      />
      <Select
        label="Filtrer par type"
        value={kind}
        options={[{ value: '', label: 'Toutes les actions' }, ...Object.keys(AUDIT_KINDS).map((value) => ({ value, label: value }))]}
        onChange={filter(setKind)}
      />
      {rows.length === 0 ? (
        <Empty title="Aucun résultat" text="Aucune action ne correspond à ces filtres." icon="search" />
      ) : (
        <>
          <Lines table={table} rows={rows.slice(0, shown)} />
          {rows.length > shown && <Button look="secondary" label={`Afficher plus d’actions (${rows.length - shown})`} onPress={() => setShown(shown + STEP)} />}
          <Button look="secondary" icon="download" label="Exporter (CSV)" onPress={() => void csv()} />
        </>
      )}
    </Card>
  );
}
