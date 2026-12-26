import { callsData, companyName, type CallTarget } from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useTcx } from '../../features/calls/CallsWith';
import { CampaignSheet } from '../../features/calls/CampaignSheet';
import { Dialler } from '../../features/calls/Dialler';
import { KIND, outcomeLabel, phoneOf, PRIORITY } from '../../features/calls/sheet';
import { Line } from '../../features/Line';
import { PagedList } from '../../features/PagedList';
import { count, euros, late } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { call, openTcx } from '../../lib/links';
import { matches } from '../../lib/text';
import { Badge, Button, Chips, css, Notice, SearchField, Stat, Txt } from '../../ui/kit';

const TABS = {
  all: { label: 'Tous', test: () => true },
  callback: { label: 'Rappels', test: (item: CallTarget) => item.kind === 'CALLBACK' },
  missed: { label: 'Manqués', test: (item: CallTarget) => item.kind === 'MISSED' },
  high: { label: 'Priorité haute', test: (item: CallTarget) => item.priority === 'HIGH' },
} as const;
type Tab = keyof typeof TABS;

export default function Calls() {
  const [campaign, setCampaign] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const { data, error, isPending, isRefetching, refetch } = useApi(callsData, campaign ? `/calls?campaign=${encodeURIComponent(campaign)}` : '/calls');
  const tcx = useTcx();
  const targets = data?.targets ?? [];
  // Without the API of 3CX, no missed call is known.
  const tabs = (Object.keys(TABS) as Tab[]).filter((id) => id !== 'missed' || data?.licence !== 'WITHOUT_API');
  const shown = targets.filter(
    (item) => TABS[tab].test(item) && matches(query, [item.debtor, item.siret, item.creditor, ...item.coordinates.map((entry) => entry.value)].join(' ')),
  );
  return (
    <>
      <PagedList
        items={shown.map((target) => ({ id: target.caseId, target }))}
        pending={isPending}
        error={data ? null : error}
        refreshing={isRefetching}
        onRefresh={() => void refetch()}
        empty={
          targets.length
            ? { title: query ? 'Aucun résultat' : 'Aucun appel dans ce filtre', text: 'Les autres appels de votre file vous attendent.' }
            : { title: 'File d’appels terminée', text: 'Aucun appel à passer pour le moment. Les rappels du jour s’ajouteront automatiquement.' }
        }
        row={({ target }) => <CallLine target={target} campaign={data?.campaignId ?? null} />}
        header={
          <View style={{ paddingVertical: 12, gap: 12 }}>
            {data && (
              <View style={{ paddingHorizontal: 16, gap: 12 }}>
                <Txt kind="small">Campagne « {data.campaign} »</Txt>
                <View style={[css.wrap, { alignItems: 'stretch' }]}>
                  <Stat label="Objectif du jour" value={`${count(data.stats.calls)} / ${count(data.stats.target)}`} sub="appels" />
                  <Stat label="Débiteurs joints" value={count(data.stats.reached)} />
                  <Stat label="Promesses obtenues" value={data.stats.promises} tone="success" />
                </View>
                {data.demo && (
                  <Notice
                    tone="info"
                    title="Téléphonie simulée"
                    text="La téléphonie est en mode « Simulé » (Paramètres techniques › Téléphonie) : la file d’appels n’est pas tenue. L’espace web n’en montre que des exemples."
                  />
                )}
                <View style={css.wrap}>
                  <Button look="secondary" label="Changer de campagne" onPress={() => setChoosing(true)} />
                  {tcx && <Button look="secondary" icon="external" label="Ouvrir 3CX" onPress={() => void openTcx()} />}
                </View>
                {!!data.campaignId && <Button look="link" label="Revenir aux appels du jour" onPress={() => setCampaign(null)} />}
                {!data.demo && targets.length === 0 && <Dialler />}
                <SearchField value={query} onChange={setQuery} placeholder="Débiteur, SIRET, numéro…" />
              </View>
            )}
            {data && (
              <Chips<Tab>
                label="File d’appels"
                value={tab}
                onChange={setTab}
                choices={tabs.map((id) => ({ value: id, label: TABS[id].label, count: targets.filter(TABS[id].test).length }))}
              />
            )}
          </View>
        }
      />
      {choosing && (
        <CampaignSheet
          current={data?.campaignId ?? null}
          onClose={() => setChoosing(false)}
          onChoose={(id) => {
            setChoosing(false);
            setCampaign(id);
          }}
        />
      )}
    </>
  );
}

function CallLine({ target, campaign }: { target: CallTarget; campaign: string | null }) {
  const debtor = companyName(target.debtor);
  const kind = KIND[target.kind];
  const done = target.doneOutcome && outcomeLabel(target.doneOutcome);
  const phone = phoneOf(target)?.value;
  const open = () => router.push({ pathname: '/appels/[id]', params: { id: target.caseId, ...(campaign ? { campagne: campaign } : {}) } });
  return (
    <Line
      label={[
        debtor,
        euros(target.amount),
        kind.label,
        target.slot,
        target.reason,
        `priorité ${PRIORITY[target.priority].toLowerCase()}`,
        done && `qualifié : ${done}`,
      ]
        .filter(Boolean)
        .join(', ')}
      hint="Ouvre l’appel et sa fiche"
      onPress={open}
      // The sheet opens under 3CX: it is there to be filled in once the call is over.
      shortcut={
        phone && !done
          ? {
              label: 'Appeler',
              icon: 'phone',
              onPress: () => {
                open();
                void call(phone);
              },
            }
          : undefined
      }
    >
      <View style={css.between}>
        <Txt kind="strong" style={css.grow}>
          {debtor}
        </Txt>
        <Txt kind="strong">{euros(target.amount)}</Txt>
      </View>
      <Txt kind="small">{[companyName(target.creditor), late(target.daysLate)].filter(Boolean).join(' · ')}</Txt>
      <Txt>
        {target.slot} · {target.reason}
      </Txt>
      <View style={css.wrap}>
        <Badge label={kind.label} tone={kind.tone} />
        {target.priority === 'HIGH' && <Badge label="Priorité haute" tone="danger" />}
        {!!done && <Badge label={done} tone="success" />}
      </View>
    </Line>
  );
}
