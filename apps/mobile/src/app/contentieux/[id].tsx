import { companyName, formatCents, formatDate, litigationData } from '@legarec/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { CaseName } from '../../features/CaseName';
import { EditProcedure } from '../../features/litigation/EditProcedure';
import { CONSENT, nameOf, nextStage, stageLabel } from '../../features/litigation/procedure';
import { useProcedure } from '../../features/litigation/useProcedure';
import { useApi } from '../../lib/data';
import { Button, Card, css, Empty, Fact, Failure, PageOutline, Txt } from '../../ui/kit';

export default function Procedure() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isPending, refetch } = useApi(litigationData, '/litigation');
  const { advance, close, consent } = useProcedure();
  const [editing, setEditing] = useState(false);
  if (isPending) return <PageOutline />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  const item = data.cases.find((entry) => entry.id === id);
  if (!item) return <Empty title="Procédure introuvable" text="Ce dossier n’est plus en contentieux." />;
  const next = nextStage(item);
  return (
    <ScrollView contentContainerStyle={css.page}>
      <Card>
        <CaseName caseId={item.caseId} name={nameOf(item)} text={item.identifier} />
        <View style={{ gap: 6 }}>
          <Fact label="Étape" value={`${stageLabel(item.stage)} depuis le ${formatDate(item.stageSince)}`} />
          <Fact label="Créancier" value={companyName(item.creditor)} />
          <Fact label="Montant" value={formatCents(item.amount)} />
          <Fact label="Reste dû" value={formatCents(item.balance)} strong />
          <Fact label="Accord du créancier" value={CONSENT[item.consent]} />
        </View>
      </Card>
      {item.canAct && (
        <View style={{ gap: 8 }}>
          {item.consent === 'WAITING' && <Button icon="check" label="Noter l’accord du créancier" onPress={() => consent(item)} />}
          {next && <Button icon="next" label={`Passer à : ${next.label}`} onPress={() => advance(item)} />}
          <Button look="secondary" label="Clore la procédure" onPress={() => close(item)} />
        </View>
      )}
      <Card title="Suivi">
        <View style={{ gap: 6 }}>
          <Fact label="Juridiction" value={item.court || '—'} />
          <Fact label="Intervenant" value={item.partnerName || '—'} />
        </View>
        {item.canAct && (
          <Button look="secondary" icon="edit" label="Modifier" spoken="Modifier la juridiction et l’intervenant" onPress={() => setEditing(true)} />
        )}
      </Card>
      <Card title="Historique de la procédure">
        {item.events.map((event, index) => (
          <View key={`${index}-${event.date}`} accessible>
            <Txt kind="strong">{event.title}</Txt>
            <Txt kind="small">
              {formatDate(event.date)} · {event.who}
            </Txt>
          </View>
        ))}
      </Card>
      {editing && <EditProcedure item={item} onClose={() => setEditing(false)} />}
    </ScrollView>
  );
}
