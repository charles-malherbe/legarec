import { companyName, newReminder, REMINDER_LABELS, reminderPlanned, reminderTargets, caseLabel, siretText } from '@legarec/contracts';
import { AffichageCompact, Alerte, Bouton, Carte, Champ, EtatListe, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { use, useState } from 'react';
import type { z } from 'zod';
import { useApi, useChange } from '../../app/data';
import css from './Reminders.module.css';

const TYPES = ['CALL', 'EMAIL', 'SMS', 'LETTER'] as const;
type Type = (typeof TYPES)[number];
type Target = z.infer<typeof reminderTargets>['items'][number];
/** The object proposed for each channel, until something else is typed (11/12/2026). */
const TITLES: Record<Type, string> = {
  CALL: 'Appel de relance',
  EMAIL: 'E-mail de relance',
  SMS: 'SMS de relance',
  LETTER: 'Courrier de relance',
};
/** The days offered in one click, counted from today. */
const SOON = [
  { label: 'Aujourd’hui', days: 0 },
  { label: 'Demain', days: 1 },
  { label: 'Dans 3 jours', days: 3 },
  { label: 'Dans une semaine', days: 7 },
] as const;
const SHOWN = 8;

const plus = (day: string, days: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const longDay = (day: string) =>
  new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
const labelOf = (item: Target) => `${companyName(item.name)} · ${companyName(item.creditor)}`;
/** Without accents nor case: « societe » finds « Société ». */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Adds a manual reminder to the agenda; nothing is sent before its own confirmation. The debtor is found by typing (name,
 * creditor or reference), the day in one click, the object proposed by the channel, and a sentence says what will be planned.
 */
export function PlanReminder({ date: picked, today, onDone }: { date: string; today: string; onDone: (date: string) => void }) {
  const { data, error, refetch } = useApi(reminderTargets, '/reminders/targets');
  // Beside the calendar in the application: « Annuler » closes it, always in sight under the fields.
  const compact = use(AffichageCompact);
  const change = useChange();
  const toast = useToast();
  const initialDate = picked < today ? today : picked;
  const [form, setForm] = useState({ caseId: '', type: 'CALL' as Type, date: initialDate, time: '', title: TITLES.CALL });
  const [search, setSearch] = useState('');
  // The object follows the channel as long as nobody typed one.
  const [titleTyped, setTitleTyped] = useState(false);
  const [saving, setSaving] = useState(false);
  // Another day chosen in the agenda moves the date and keeps the rest of the form.
  const [followed, setFollowed] = useState(initialDate);
  if (followed !== initialDate) {
    setFollowed(initialDate);
    setForm({ ...form, date: initialDate });
  }
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!data)
    return (
      <Carte title="Planifier une relance">
        <EtatListe kind={error ? 'error' : 'loading'} compact onAction={() => void refetch()} />
      </Carte>
    );
  const chosen = data.items.find((item) => item.id === form.caseId);
  const words = plain(search).split(/\s+/u).filter(Boolean);
  const found =
    chosen && search === labelOf(chosen)
      ? []
      : data.items.filter((item) => {
          const text = plain(`${item.name} ${item.creditor} ${item.reference ?? ''} ${item.siret ?? ''} ${siretText(item.siret)}`);
          return words.length > 0 && words.every((word) => text.includes(word));
        });
  const pickType = (type: Type) => setForm({ ...form, type, title: titleTyped ? form.title : TITLES[type] });
  const submit = async () => {
    const parsed = newReminder.safeParse(form);
    if (parsed.success && parsed.data.date < today) return setErrors({ date: 'Choisissez aujourd’hui ou une date à venir.' });
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
    setErrors({});
    setSaving(true);
    try {
      const { id, limit } = await change('/reminders', { body: parsed.data, schema: reminderPlanned });
      toast({
        message: limit ? `Relance planifiée. Attention : ${limit}.` : 'Relance planifiée.',
        undo: () => void change(`/reminders/${id}`, { method: 'DELETE' }),
      });
      onDone(form.date);
    } catch {
      setErrors({ form: 'La relance n’a pas été enregistrée. Réessayez.' });
    } finally {
      setSaving(false);
    }
  };
  const summary =
    chosen && form.date >= today
      ? `${REMINDER_LABELS[form.type]} le ${longDay(form.date)}${form.time ? ` à ${form.time.replace(':', ' h ')}` : ''}, pour ${companyName(chosen.name)} (${companyName(chosen.creditor)}).`
      : null;
  return (
    <Carte title="Planifier une relance" {...(!compact && { actionLabel: 'Fermer', onAction: () => onDone(initialDate) })}>
      <form
        className={layout.stack}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {errors.form && <Alerte tone="danger" text={errors.form} />}
        <Champ
          label="Débiteur"
          type="search"
          value={search}
          placeholder={compact ? 'Nom, SIRET ou référence' : 'Nom du débiteur, du créancier, SIRET ou référence'}
          help={
            chosen
              ? [caseLabel(chosen.siret, chosen.reference ? `Dossier ${chosen.reference}` : ''), companyName(chosen.creditor)].filter(Boolean).join(' · ')
              : `${data.items.length} dossier${data.items.length > 1 ? 's' : ''} sur lesquels vous agissez : tapez un nom ou une référence`
          }
          error={errors.caseId}
          autoFocus
          suggestions={{
            label: 'Débiteurs trouvés',
            items: found.slice(0, SHOWN).map((item) => ({ value: item.id, label: labelOf(item), hint: caseLabel(item.siret, item.reference ?? '') })),
            onPick: (id) => {
              const item = data.items.find((entry) => entry.id === id);
              if (!item) return;
              setForm({ ...form, caseId: id });
              setSearch(labelOf(item));
              setErrors({ ...errors, caseId: '' });
            },
          }}
          onChange={(text) => {
            setSearch(text);
            // Typing again forgets the debtor chosen, until one is picked.
            if (chosen && text !== labelOf(chosen)) setForm({ ...form, caseId: '' });
          }}
        />
        {words.length > 0 && !chosen && found.length === 0 && <p className={layout.hint}>Aucun dossier ne correspond à « {search.trim()} ».</p>}
        <fieldset className={css.choice}>
          <legend className={css.choiceLegend}>Canal</legend>
          <div className={css.choiceButtons}>
            {TYPES.map((type) => (
              <Bouton
                key={type}
                variant={form.type === type ? 'primary' : 'secondary'}
                size="sm"
                label={REMINDER_LABELS[type]}
                pressed={form.type === type}
                onPress={() => pickType(type)}
              />
            ))}
          </div>
        </fieldset>
        <div className={compact ? css.pair : layout.form}>
          <Champ label="Date" type="date" value={form.date} error={errors.date} onChange={(date) => setForm({ ...form, date })} />
          <Champ
            label="Heure"
            type="time"
            optional
            value={form.time}
            error={errors.time}
            help="Sans heure : dans la journée"
            onChange={(time) => setForm({ ...form, time })}
          />
        </div>
        <div className={css.choiceButtons} role="group" aria-label="Dates proposées">
          {SOON.map((soon) => {
            const day = plus(today, soon.days);
            return (
              <Bouton
                key={soon.label}
                variant="ghost"
                size="xs"
                label={soon.label}
                ariaLabel={`${soon.label} : ${longDay(day)}`}
                pressed={form.date === day}
                onPress={() => setForm({ ...form, date: day })}
              />
            );
          })}
        </div>
        <Champ
          label="Objet"
          value={form.title}
          error={errors.title}
          maxLength={200}
          onChange={(title) => {
            setTitleTyped(true);
            setForm({ ...form, title });
          }}
        />
        {summary && <p className={layout.muted}>{summary}</p>}
        <div className={compact ? css.foot : layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={() => onDone(initialDate)} />
          <Bouton type="submit" label="Planifier" loading={saving} />
        </div>
      </form>
    </Carte>
  );
}
