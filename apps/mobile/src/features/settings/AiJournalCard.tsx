import { AI_FEATURE_LABELS, AI_JOURNAL_PAGE, aiJournal, canAccessTechnicalSettings, formatDateTime, formatMicroEuros } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '../../lib/client';
import { useApi } from '../../lib/data';
import { useUser } from '../../lib/session';
import { useExport } from '../../lib/useExport';
import { Badge, Button, Card, css, Empty, Failure, Loading, Row, Txt } from '../../ui/kit';
import { decisionOf, journalSummary } from './ai';

/**
 * Every suggestion with the decision taken, what was sent in short, the model and the cost; never the suggestion itself
 * (docs/ia.md). The Director and the Developer only.
 */
export function AiJournalCard({ title, description }: { title: string; description: string }) {
  const allowed = canAccessTechnicalSettings(useUser());
  const [page, setPage] = useState(1);
  const { data, error, refetch } = useApi(aiJournal, `/ai/journal?page=${page}&size=${AI_JOURNAL_PAGE}`, { enabled: allowed });
  const { exporting, exportFile } = useExport();
  const refused = !allowed || (error instanceof ApiError && error.status === 403);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const summary = data ? journalSummary(data) : [];
  return (
    <Card title={title}>
      <Txt kind="small">{description}</Txt>
      {refused ? (
        <Empty title="Accès réservé" text="Le journal de l’IA est réservé au Directeur et au Développeur." icon="lock" />
      ) : !data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : data.total === 0 ? (
        <Empty
          title="Aucune suggestion pour le moment"
          text="Chaque suggestion de l’IA apparaîtra ici avec la décision prise, dès que l’assistant sera activé."
          icon="sparkle"
        />
      ) : (
        <>
          {summary.length > 0 && (
            <View style={{ gap: 6 }}>
              <Txt kind="strong">30 derniers jours :</Txt>
              <View style={css.wrap}>
                {summary.map((item) => (
                  <Badge key={item.label} {...item} />
                ))}
              </View>
            </View>
          )}
          <View>
            {data.items.map((row, index) => (
              <Row key={row.id} last={index === data.items.length - 1}>
                <View accessible style={[css.grow, { gap: 4 }]}>
                  <Txt kind="strong">{AI_FEATURE_LABELS[row.feature]}</Txt>
                  <Txt kind="small">{[formatDateTime(row.at), row.caseReference, row.colleague].filter(Boolean).join(' · ')}</Txt>
                  <Badge {...decisionOf(row)} />
                  <Txt kind="small">Entrée envoyée : {row.input}</Txt>
                  <Txt kind="small">{`${row.model ?? 'Aucun modèle'} · ${row.promptVersion} · ${formatMicroEuros(row.costMicro)}`}</Txt>
                </View>
              </Row>
            ))}
          </View>
          {pages > 1 && (
            <View style={css.between}>
              <Button look="secondary" icon="previous" label="Précédente" disabled={page === 1} onPress={() => setPage(page - 1)} />
              <Txt kind="small">{`${page} sur ${pages}`}</Txt>
              <Button look="secondary" icon="next" label="Suivante" disabled={page >= pages} onPress={() => setPage(page + 1)} />
            </View>
          )}
          <Button look="secondary" icon="download" label="Exporter le journal" busy={exporting} onPress={() => void exportFile('/ai/journal/export')} />
        </>
      )}
    </Card>
  );
}
