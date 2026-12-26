import { companyName, formatDate, LITIGATION_STAGES, litigationData, type LitigationCase } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Line } from '../../features/Line';
import { nameOf, stageLabel } from '../../features/litigation/procedure';
import { PagedList } from '../../features/PagedList';
import { count, euros } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { matches } from '../../lib/text';
import { Select } from '../../ui/forms';
import { Badge, Chips, css, SearchField, Stat, Txt } from '../../ui/kit';

const EVERYONE = '';
export default function Litigation() {
  const { data, error, isPending, isRefetching, refetch } = useApi(litigationData, '/litigation');
  const [stage, setStage] = useState('all');
  const [partner, setPartner] = useState(EVERYONE);
  const [query, setQuery] = useState('');
  const cases = data?.cases ?? [];
  const partners = [...new Set(cases.map((item) => item.partnerName).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const shown = cases.filter(
    (item) =>
      (stage === 'all' || item.stage === Number(stage)) &&
      (partner === EVERYONE || item.partnerName === partner) &&
      matches(query, [item.debtor, item.identifier, item.court, item.creditor, item.partnerName].join(' ')),
  );
  const stats = data?.stats;
  const total = data?.stageTotals[Number(stage)];
  return (
    <PagedList
      items={shown}
      pending={isPending}
      error={data ? null : error}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      empty={
        cases.length
          ? { title: 'Aucun résultat', text: 'Changez d’étape ou d’intervenant, ou vérifiez l’orthographe.' }
          : { title: 'Aucune procédure en cours', text: 'Les dossiers passés en contentieux apparaissent ici.' }
      }
      row={(item) => <ProcedureLine item={item} />}
      header={
        <View style={{ paddingVertical: 12, gap: 12 }}>
          <View style={{ paddingHorizontal: 16, gap: 12 }}>
            {stats && (
              <View style={[css.wrap, { alignItems: 'stretch' }]}>
                <Stat label="Montant en contentieux" value={euros(stats.amount)} sub={`${count(stats.count)} dossiers`} />
                <Stat label="Titres exécutoires" value={count(stats.titles)} sub="obtenus dans l’année" tone="success" />
                <Stat label="Accord créancier attendu" value={count(stats.waiting)} sub="avant engagement de frais" tone="warning" />
              </View>
            )}
            <SearchField value={query} onChange={setQuery} placeholder="Débiteur, SIRET, juridiction…" />
          </View>
          <Chips
            label="Étape de la procédure"
            value={stage}
            onChange={setStage}
            choices={[
              { value: 'all', label: 'Toutes', count: stats?.count },
              ...LITIGATION_STAGES.map((item, index) => ({ value: String(index), label: item.label, count: data?.stageTotals[index]?.count })),
            ]}
          />
          <View style={{ paddingHorizontal: 16, gap: 8 }}>
            {partners.length > 0 && (
              <Select
                label="Intervenant"
                value={partner}
                options={[{ value: EVERYONE, label: 'Tous les intervenants' }, ...partners.map((value) => ({ value, label: value }))]}
                onChange={setPartner}
              />
            )}
            {total && (
              <Txt kind="small">
                {euros(total.amount)} · {LITIGATION_STAGES[Number(stage)]?.hint}
              </Txt>
            )}
          </View>
        </View>
      }
    />
  );
}

function ProcedureLine({ item }: { item: LitigationCase }) {
  const name = nameOf(item);
  const waiting = item.consent === 'WAITING';
  const since = `depuis le ${formatDate(item.stageSince)}`;
  return (
    <Line
      label={[name, euros(item.amount), companyName(item.creditor), stageLabel(item.stage), since, waiting && 'accord créancier attendu']
        .filter(Boolean)
        .join(', ')}
      hint="Ouvre la procédure"
      onPress={() => router.push({ pathname: '/contentieux/[id]', params: { id: item.id } })}
    >
      <View style={css.between}>
        <Txt kind="strong" short style={css.grow}>
          {name}
        </Txt>
        <Txt kind="strong">{euros(item.amount)}</Txt>
      </View>
      <Txt kind="small" short>
        {[companyName(item.creditor), item.partnerName].filter(Boolean).join(' · ')}
      </Txt>
      <View style={css.wrap}>
        <Badge label={stageLabel(item.stage)} tone={item.stage === LITIGATION_STAGES.length - 1 ? 'neutral' : 'info'} />
        {/* One or the other, both on the page: the line stays on one row. */}
        {waiting ? <Badge label="Accord créancier attendu" tone="warning" /> : <Txt kind="small">{since}</Txt>}
      </View>
    </Line>
  );
}
