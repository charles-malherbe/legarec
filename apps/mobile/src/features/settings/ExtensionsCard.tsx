import { membersData, personName, ROLE_LABELS, type Member } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi, useChange } from '../../lib/data';
import { Sheet } from '../../ui/feedback';
import { Button, Card, css, Empty, Failure, Field, Loading, Row, Txt } from '../../ui/kit';
import { useAct } from '../useAct';

/** The 3CX extension of each member of the team (28/11/2026). Same route as Équipe: the API decides who may change it. */
export function ExtensionsCard({ title, description }: { title: string; description: string }) {
  const { data, error, refetch } = useApi(membersData, '/members');
  const change = useChange();
  const { act, busy } = useAct();
  const [editing, setEditing] = useState<Member | null>(null);
  const [extension, setExtension] = useState('');
  const [problem, setProblem] = useState<string>();
  const rows = data?.members.filter((item) => item.role !== 'CREDITOR' && item.status === 'ACTIVE') ?? [];
  const save = async (member: Member) => {
    const next = extension.trim();
    if (next && !/^\d{2,6}$/u.test(next)) return setProblem('De 2 à 6 chiffres, ou vide pour le standard seul.');
    const put = (value: string | null) => change(`/members/${member.id}/extension`, { method: 'PUT', body: { extension: value } });
    if (
      await act(
        () => put(next || null),
        'Poste 3CX enregistré.',
        () => put(member.extension),
      )
    )
      setEditing(null);
  };
  return (
    <Card title={title}>
      <Txt kind="small">{description}</Txt>
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : rows.length === 0 ? (
        <Empty title="Aucun collaborateur actif" text="Les comptes de l’équipe apparaissent ici." icon="users" />
      ) : (
        <View>
          {rows.map((row, index) => {
            const name = personName(row.firstName, row.lastName);
            const shown = row.extension ?? 'Standard seul';
            return (
              <Row
                key={row.id}
                last={index === rows.length - 1}
                label={`Modifier le poste de ${name}, ${shown}`}
                onPress={
                  data.canEditExtension
                    ? () => {
                        setEditing(row);
                        setExtension(row.extension ?? '');
                        setProblem(undefined);
                      }
                    : undefined
                }
              >
                <View style={css.grow}>
                  <Txt kind="strong">{name}</Txt>
                  <Txt kind="small">{ROLE_LABELS[row.role]}</Txt>
                  <Txt>{shown}</Txt>
                </View>
              </Row>
            );
          })}
        </View>
      )}
      {editing && (
        <Sheet
          title="Poste 3CX"
          description={personName(editing.firstName, editing.lastName)}
          busy={busy}
          onClose={() => setEditing(null)}
          foot={<Button label="Enregistrer" busy={busy} onPress={() => void save(editing)} />}
        >
          <Field
            label={`Poste de ${personName(editing.firstName, editing.lastName)}`}
            help="De 2 à 6 chiffres, ou vide pour le standard seul."
            keyboardType="number-pad"
            maxLength={6}
            value={extension}
            error={problem}
            onChangeText={(next) => {
              setExtension(next);
              setProblem(undefined);
            }}
          />
        </Sheet>
      )}
    </Card>
  );
}
