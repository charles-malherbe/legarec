import { callCampaigns, companyName, DAY_CALLS, newCallCampaign, parseCents, type CallCampaign } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { z } from 'zod';
import { count, euros } from '../../lib/cases';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { errorsOf } from '../../lib/errors';
import { failureText, Sheet } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Button, css, Failure, Field, Icon, Loading, Problem, Row, Txt } from '../../ui/kit';
import { useAct } from '../useAct';

/** « 60 jours de retard ou plus · 5 000 € dus ou plus · Matériaux Delta ». */
const ruleOf = (item: CallCampaign) =>
  [
    `${count(item.minDaysLate)} jours de retard ou plus`,
    item.minAmount === null ? null : `${euros(item.minAmount)} dus ou plus`,
    item.creditorId === null ? 'tous les créanciers' : item.creditor ? companyName(item.creditor) : 'un seul créancier',
  ]
    .filter(Boolean)
    .join(' · ');

/** The calls of the day, or a campaign whose cases follow them in the queue. */
export function CampaignSheet({ current, onChoose, onClose }: { current: string | null; onChoose: (id: string | null) => void; onClose: () => void }) {
  const { data, error, isPending, refetch } = useApi(callCampaigns, '/calls/campaigns');
  const change = useChange();
  const { act, busy } = useAct();
  const [creating, setCreating] = useState(false);
  const archive = async (item: CallCampaign) => {
    const put = (archived: boolean) => change(`/calls/campaigns/${item.id}`, { method: 'PUT', body: { archived } });
    onClose();
    if (
      await act(
        () => put(true),
        `Campagne « ${item.name} » archivée : elle n’est plus proposée.`,
        () => put(false),
      )
    )
      if (current === item.id) onChoose(null);
  };
  if (creating && data) return <NewCampaign creditors={data.creditors} onClose={() => setCreating(false)} onCreated={onChoose} />;
  return (
    <Sheet
      title="Changer de campagne"
      description="Les dossiers de la campagne suivent, dans la file, les appels du jour."
      onClose={onClose}
      foot={data?.canManage && <Button look="secondary" icon="plus" label="Nouvelle campagne" onPress={() => setCreating(true)} />}
    >
      {isPending ? (
        <Loading />
      ) : !data ? (
        <Failure error={error} onRetry={() => void refetch()} />
      ) : (
        <View>
          <Campaign
            name={DAY_CALLS}
            text="Appels manqués, appels prévus dans l’agenda, promesses non tenues et appels du jour, sans campagne."
            chosen={current === null}
            onPress={() => onChoose(null)}
          />
          {data.campaigns.map((item) => (
            <View key={item.id}>
              <Campaign
                name={item.name}
                text={`${ruleOf(item)}\nCréée par ${item.author} le ${item.created}`}
                chosen={current === item.id}
                onPress={() => onChoose(item.id)}
              />
              {data.canManage && (
                <Button
                  look="link"
                  icon="archive"
                  label="Archiver"
                  spoken={`Archiver la campagne ${item.name}`}
                  disabled={busy}
                  onPress={() => void archive(item)}
                />
              )}
            </View>
          ))}
          {data.campaigns.length === 0 && <Txt kind="small">Aucune campagne pour l’instant.</Txt>}
        </View>
      )}
    </Sheet>
  );
}

const Campaign = ({ name, text, chosen, onPress }: { name: string; text: string; chosen: boolean; onPress: () => void }) => (
  <Row onPress={onPress} chevron={false} label={`${name}${chosen ? ', choisie' : ''}. ${text}`}>
    <View style={css.between}>
      <View style={css.grow}>
        <Txt kind="strong">{name}</Txt>
        <Txt kind="small">{text}</Txt>
      </View>
      {chosen && <Icon name="check" color="marine-text" />}
    </View>
  </Row>
);

function NewCampaign(props: { creditors: { id: string; name: string }[]; onClose: () => void; onCreated: (id: string) => void }) {
  const { creditors, onClose, onCreated } = props;
  const change = useChange();
  const [form, setForm] = useState({ name: '', days: '60', amount: '', creditorId: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (part: Partial<typeof form>) => setForm({ ...form, ...part });
  const save = async () => {
    const amount = form.amount.trim() ? parseCents(form.amount) : null;
    const read = newCallCampaign.safeParse({
      name: form.name,
      minDaysLate: /^\d+$/u.test(form.days.trim()) ? Number(form.days) : -1,
      minAmount: amount,
      creditorId: form.creditorId || null,
    });
    const found = {
      ...(read.success ? {} : errorsOf(read.error)),
      ...(form.amount.trim() && amount === null ? { minAmount: 'Montant incorrect : écrivez par exemple 5 000 ou 1 250.50.' } : {}),
    };
    setErrors(found);
    if (!read.success || Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      onCreated((await change('/calls/campaigns', { body: read.data, schema: z.object({ id: z.string() }) })).id);
    } catch (error) {
      setErrors(
        error instanceof ApiError && error.status === 409
          ? { name: 'Une campagne proposée porte déjà ce nom.' }
          : { form: `La campagne n’a pas pu être créée. ${failureText(error)}` },
      );
      setBusy(false);
    }
  };
  return (
    <Sheet
      title="Nouvelle campagne"
      busy={busy}
      onClose={onClose}
      foot={
        <>
          <Button label="Créer la campagne" busy={busy} onPress={() => void save()} />
          <Button look="secondary" label="Annuler" disabled={busy} onPress={onClose} />
        </>
      }
    >
      <Field
        label="Nom de la campagne"
        maxLength={60}
        placeholder="Retards 60 j +"
        value={form.name}
        error={errors.name}
        onChangeText={(name) => set({ name })}
      />
      <Field
        label="Retard minimal (jours)"
        help="Retard de la plus ancienne facture impayée du dossier."
        keyboardType="number-pad"
        value={form.days}
        error={errors.minDaysLate}
        onChangeText={(days) => set({ days })}
      />
      <Field
        label="Montant dû minimal (€, facultatif)"
        keyboardType="decimal-pad"
        value={form.amount}
        error={errors.minAmount}
        onChangeText={(amount) => set({ amount })}
      />
      <Select
        label="Créancier"
        value={form.creditorId}
        options={[{ value: '', label: 'Tous les créanciers' }, ...creditors.map((item) => ({ value: item.id, label: companyName(item.name) }))]}
        onChange={(creditorId) => set({ creditorId })}
      />
      <Txt kind="small">
        Seuls les dossiers ouverts dont le premier courrier est parti y entrent, hors litige, contentieux, échéancier en cours et promesse de paiement à venir.
        Les plafonds d’appels et les procédures collectives s’appliquent comme pour le reste de la file.
      </Txt>
      {!!errors.form && <Problem text={errors.form} />}
    </Sheet>
  );
}
