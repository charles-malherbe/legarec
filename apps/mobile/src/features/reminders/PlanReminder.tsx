import { companyName, daysLater, newReminder, REMINDER_LABELS, reminderPlanned, reminderTargets } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi, useChange } from '../../lib/data';
import { longDay } from '../../lib/days';
import { errorsOf } from '../../lib/errors';
import { count } from '../../lib/cases';
import { matches } from '../../lib/text';
import { failureText, Sheet, useToast } from '../../ui/feedback';
import { Button, css, Failure, Loading, Problem, Row, SearchField, Txt } from '../../ui/kit';
import { TITLES } from './agenda';
import { When, type Plan } from './When';

/** The days offered in one press, counted from today. */
const SOON = [
  { label: 'Aujourd’hui', days: 0 },
  { label: 'Demain', days: 1 },
  { label: 'Dans 3 jours', days: 3 },
  { label: 'Dans une semaine', days: 7 },
] as const;
const SHOWN = 8;

/** Adds a reminder to the agenda; nothing is sent before its own confirmation. */
export function PlanReminder({ date, today, onClose }: { date: string; today: string; onClose: (planned?: string) => void }) {
  const targets = useApi(reminderTargets, '/reminders/targets');
  const change = useChange();
  const toast = useToast();
  const [form, setForm] = useState<Plan>({ type: 'CALL', date: date < today ? today : date, time: '', title: TITLES.CALL });
  const [caseId, setCaseId] = useState('');
  const [search, setSearch] = useState('');
  // The object follows the channel as long as nobody typed one.
  const [titled, setTitled] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const items = targets.data?.items ?? [];
  const target = items.find((item) => item.id === caseId);
  const found = search.trim() ? items.filter((item) => matches(search, `${item.name} ${item.creditor} ${item.reference ?? ''}`)) : [];

  const update = (part: Partial<Plan>) => {
    if (part.title !== undefined) setTitled(true);
    setForm({ ...form, ...part, ...(part.type && !titled ? { title: TITLES[part.type] } : {}) });
  };
  const save = async () => {
    const read = newReminder.safeParse({ ...form, caseId });
    if (!read.success) return setErrors(errorsOf(read.error));
    if (read.data.date < today) return setErrors({ date: 'Choisissez aujourd’hui ou une date à venir.' });
    setErrors({});
    setBusy(true);
    try {
      const { id, limit } = await change('/reminders', { body: read.data, schema: reminderPlanned });
      onClose(form.date);
      toast({
        message: limit ? `Relance planifiée. Attention : ${limit}.` : 'Relance planifiée.',
        undo: () => void change(`/reminders/${id}`, { method: 'DELETE' }).catch((error: unknown) => toast({ tone: 'danger', message: failureText(error) })),
      });
    } catch (error) {
      setErrors({ form: `La relance n’a pas été enregistrée. ${failureText(error)}` });
      setBusy(false);
    }
  };
  return (
    <Sheet
      title="Planifier une relance"
      busy={busy}
      onClose={() => onClose()}
      foot={
        <>
          <Button label="Planifier" busy={busy} disabled={!targets.data} onPress={() => void save()} />
          <Button look="secondary" label="Annuler" disabled={busy} onPress={() => onClose()} />
        </>
      }
    >
      {targets.isPending ? (
        <Loading />
      ) : !targets.data ? (
        <Failure error={targets.error} onRetry={() => void targets.refetch()} />
      ) : (
        <>
          <View style={css.field}>
            <Txt kind="label" color="text-2">
              Débiteur
            </Txt>
            {target ? (
              <View style={css.between}>
                <View style={css.grow}>
                  <Txt kind="strong">{companyName(target.name)}</Txt>
                  <Txt kind="small">{[target.reference && `Dossier ${target.reference}`, companyName(target.creditor)].filter(Boolean).join(' · ')}</Txt>
                </View>
                <Button look="link" label="Changer" spoken="Changer de débiteur" onPress={() => setCaseId('')} />
              </View>
            ) : (
              <>
                <SearchField value={search} onChange={setSearch} placeholder="Nom, créancier ou référence du dossier" />
                {!search.trim() && (
                  <Txt kind="small">
                    {count(items.length)} dossier{items.length > 1 ? 's' : ''} sur lesquels vous agissez : tapez un nom ou une référence
                  </Txt>
                )}
                {found.slice(0, SHOWN).map((item) => (
                  <Row
                    key={item.id}
                    chevron={false}
                    label={`${companyName(item.name)}, ${companyName(item.creditor)}`}
                    onPress={() => {
                      setCaseId(item.id);
                      setErrors({});
                    }}
                  >
                    <Txt kind="strong">{companyName(item.name)}</Txt>
                    <Txt kind="small">{[companyName(item.creditor), item.reference].filter(Boolean).join(' · ')}</Txt>
                  </Row>
                ))}
                {found.length > SHOWN && <Txt kind="small">Précisez la recherche : {count(found.length)} dossiers correspondent.</Txt>}
                {!!search.trim() && found.length === 0 && <Txt kind="small">Aucun dossier ne correspond à « {search.trim()} ».</Txt>}
              </>
            )}
            {!!errors.caseId && <Problem text={errors.caseId} />}
          </View>
          <When form={form} errors={errors} today={today} onChange={update} />
          <View style={css.wrap}>
            {SOON.map((soon) => {
              const day = daysLater(today, soon.days);
              return (
                <Button
                  key={soon.label}
                  look={form.date === day ? 'primary' : 'secondary'}
                  label={soon.label}
                  spoken={`${soon.label} : ${longDay(day)}`}
                  onPress={() => update({ date: day })}
                />
              );
            })}
          </View>
          {target && form.date >= today && (
            <Txt color="text-2">
              {REMINDER_LABELS[form.type]} le {longDay(form.date).toLowerCase()}
              {form.time ? ` à ${form.time.replace(':', ' h ')}` : ''}, pour {companyName(target.name)} ({companyName(target.creditor)}).
            </Txt>
          )}
          {!!errors.form && <Problem text={errors.form} />}
        </>
      )}
    </Sheet>
  );
}
