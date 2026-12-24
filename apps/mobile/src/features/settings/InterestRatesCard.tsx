import { formatDate, interestRates, todayInParis } from '@legarec/contracts';
import { ecbRateOn } from '@legarec/platform/publicData';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { RefusedError } from '../../lib/refusals';
import { Select } from '../../ui/forms';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Button, Card, css, Empty, Failure, Field, Loading, Row, Txt } from '../../ui/kit';
import { parseRate, percent, rateText, semesterLabel, semesters } from './rates';

type Rate = z.infer<typeof interestRates>['items'][number];
type Kind = Rate['kind'];
const KIND_LABELS: Record<Kind, string> = { ECB: 'Taux de la BCE', LEGAL_INDIVIDUAL: 'Taux légal (particuliers)' };
const KINDS: { value: Kind; label: string }[] = [
  { value: 'ECB', label: 'Taux de la BCE (professionnels, + 10 points)' },
  { value: 'LEGAL_INDIVIDUAL', label: KIND_LABELS.LEGAL_INDIVIDUAL },
];

/** The rates typed each semester (questions 75 and 146): the ECB's between professionals, the legal one for individuals. */
export function InterestRatesCard() {
  const { data, error, refetch } = useApi(interestRates, '/interest-rates');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [form, setForm] = useState<{ kind: Kind; semester: string; rate: string } | null>(null);
  const recap = (row: Pick<Rate, 'kind' | 'validFrom' | 'rateBp'>) => [
    { k: 'Taux', v: KIND_LABELS[row.kind] },
    { k: 'Semestre', v: semesterLabel(row.validFrom) },
    { k: 'Valeur', v: percent(row.rateBp) },
  ];
  const put = (row: Pick<Rate, 'kind' | 'validFrom' | 'rateBp'>, expected: number | null) =>
    change('/interest-rates', { method: 'PUT', body: { kind: row.kind, validFrom: row.validFrom, rateBp: row.rateBp, expected } });
  const remove = (row: Rate) =>
    confirm({
      tone: 'danger',
      title: 'Supprimer ce taux ?',
      body: 'Sans taux, aucun intérêt n’est calculé pour ce semestre.',
      details: recap(row),
      confirmLabel: 'Supprimer le taux',
      onConfirm: async () => {
        try {
          await change('/interest-rates/removal', { body: { kind: row.kind, validFrom: row.validFrom, expected: row.rateBp } });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          throw new RefusedError('Ce taux vient d’être modifié par quelqu’un d’autre : rien n’a été supprimé.');
        }
        toast({
          message: 'Taux supprimé.',
          undo: () => void put(row, null).catch(() => toast({ message: 'L’annulation n’a pas abouti.', tone: 'danger' })),
        });
      },
    });
  return (
    <Card title="Taux d’intérêt">
      <Txt kind="small">Publiés chaque semestre : à saisir par le Directeur.</Txt>
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          {data.items.length === 0 && <Empty title="Aucun taux saisi" text="Sans taux, aucun intérêt n’est calculé pour le semestre." icon="chart" />}
          <View>
            {data.items.map((row, index) => {
              const name = `${KIND_LABELS[row.kind]}, ${semesterLabel(row.validFrom)}`;
              return (
                <Row key={`${row.kind}-${row.validFrom}`} last={index === data.items.length - 1}>
                  <View style={[css.grow, { gap: 4 }]}>
                    <Txt kind="strong">{`${percent(row.rateBp)} · ${semesterLabel(row.validFrom)}`}</Txt>
                    <Txt>{KIND_LABELS[row.kind]}</Txt>
                    <Txt kind="small">{`Saisi par ${row.enteredBy} · ${formatDate(row.updatedAt)}`}</Txt>
                    {data.canEdit && (
                      <View style={css.wrap}>
                        <Button
                          look="secondary"
                          label="Modifier"
                          spoken={`Modifier : ${name}`}
                          onPress={() => setForm({ kind: row.kind, semester: row.validFrom, rate: rateText(row.rateBp) })}
                        />
                        <Button look="link" icon="trash" label="Supprimer" spoken={`Supprimer : ${name}`} onPress={() => remove(row)} />
                      </View>
                    )}
                  </View>
                </Row>
              );
            })}
          </View>
          {data.canEdit && (
            <Button
              look="secondary"
              icon="plus"
              label="Saisir un taux"
              onPress={() => setForm({ kind: 'ECB', semester: semesters(todayInParis())[1]!, rate: '' })}
            />
          )}
          {form && (
            <RateSheet
              start={form}
              onClose={() => setForm(null)}
              onSave={(row) =>
                confirm({
                  title: 'Enregistrer ce taux ?',
                  body: 'Les intérêts des dossiers concernés sont recalculés avec ce taux.',
                  details: recap(row),
                  confirmLabel: 'Enregistrer le taux',
                  onConfirm: async () => {
                    await put(row, data.items.find((item) => item.kind === row.kind && item.validFrom === row.validFrom)?.rateBp ?? null);
                    setForm(null);
                    toast({ message: 'Taux enregistré.' });
                  },
                })
              }
            />
          )}
        </>
      )}
    </Card>
  );
}

function RateSheet(props: {
  start: { kind: Kind; semester: string; rate: string };
  onClose: () => void;
  onSave: (row: Pick<Rate, 'kind' | 'validFrom' | 'rateBp'>) => void;
}) {
  const { start, onClose, onSave } = props;
  const [kind, setKind] = useState(start.kind);
  const [semester, setSemester] = useState(start.semester);
  const [rate, setRate] = useState(start.rate);
  const [problem, setProblem] = useState<string>();
  const today = todayInParis();
  // The ECB publishes its rate: proposed for a semester begun, typed only once a person chose it.
  const asked = kind === 'ECB' && semester <= today;
  const { data: published } = useQuery({
    queryKey: ['ecb-rate', semester],
    queryFn: ({ signal }) => ecbRateOn(semester, signal),
    enabled: asked,
    staleTime: 3_600_000,
  });
  const near = semesters(today);
  // A rate of an older semester, chosen to be corrected, stays in the list.
  const choices = near.includes(semester) ? near : [...near, semester].sort();
  const save = () => {
    const rateBp = parseRate(rate);
    if (rateBp === null || rateBp > 5000) return setProblem('Saisissez un taux, par exemple 2,15.');
    setProblem(undefined);
    onSave({ kind, validFrom: semester, rateBp });
  };
  return (
    <Sheet title="Taux d’intérêt" onClose={onClose} foot={<Button label="Enregistrer le taux" onPress={save} />}>
      <Select label="Taux" value={kind} options={KINDS} onChange={setKind} />
      <Select label="Semestre" value={semester} options={choices.map((value) => ({ value, label: semesterLabel(value) }))} onChange={setSemester} />
      <Field label="Valeur (%)" keyboardType="decimal-pad" placeholder="2,15" value={rate} error={problem} onChangeText={setRate} />
      {asked && published && (
        <>
          <Txt kind="small">
            {`Taux publié par la Banque centrale européenne, en vigueur au ${formatDate(semester)} : ${published.rate.toLocaleString('fr-FR')} % (depuis le ${formatDate(published.since)}).`}
          </Txt>
          <Button look="link" label="Reprendre ce taux" onPress={() => setRate(published.rate.toLocaleString('fr-FR', { minimumFractionDigits: 2 }))} />
        </>
      )}
    </Sheet>
  );
}
