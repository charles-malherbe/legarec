import { fullName, REPORT_FREQUENCY_LABELS, reportFrequency, SCHEDULED_TITLE_MAX } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { z } from 'zod';
import { useChange } from '../../lib/data';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Select, Toggle } from '../../ui/forms';
import { Button, Card, Field, Txt } from '../../ui/kit';
import { useAct } from '../useAct';
import type { Reports } from './figures';
import { Even } from '../../ui/even';

type Scheduled = Reports['scheduled'][number];
type Recipient = NonNullable<Reports['scheduledRecipients']>[number];
type Template = { id: string; name: string };
const STANDARD = { value: 'standard', label: 'Rapport standard' };
const FREQUENCIES = reportFrequency.options.map((value) => ({ value, label: REPORT_FREQUENCY_LABELS[value] }));

/** « Rapports programmés »: each leaves by e-mail to the colleagues chosen, with the figures their own rights read. */
export function ScheduledReports({ items, recipients, templates }: { items: Scheduled[]; recipients: Recipient[]; templates: Template[] }) {
  const change = useChange();
  const { act, busy } = useAct();
  const [editing, setEditing] = useState<Scheduled | 'new' | null>(null);
  const set = (id: string, active: boolean) => change(`/reports/scheduled/${id}`, { method: 'PUT', body: { active } });
  return (
    <Card title="Rapports programmés">
      <Txt kind="small">Envoyés par e-mail aux collaborateurs choisis.</Txt>
      {items.length === 0 && (
        <View>
          <Txt kind="strong">Aucun rapport programmé</Txt>
          <Txt kind="small">Un rapport part par e-mail aux collaborateurs choisis, avec ses chiffres en CSV.</Txt>
        </View>
      )}
      {items.map((item) => (
        <Even key={item.id}>
          <Toggle
            label={item.title}
            description={item.meta}
            value={item.active}
            disabled={busy}
            onChange={(active) =>
              void act(
                () => set(item.id, active),
                active ? 'Rapport programmé activé.' : 'Rapport programmé désactivé.',
                () => set(item.id, !active),
              )
            }
          />
          {item.frequency && item.recipients && (
            <Button
              look="link"
              label="Modifier"
              spoken={`Modifier le rapport ${item.title}`}
              style={{ alignSelf: 'flex-start' }}
              onPress={() => setEditing(item)}
            />
          )}
        </Even>
      ))}
      <Button look="secondary" label="Ajouter" spoken="Ajouter un rapport programmé" onPress={() => setEditing('new')} />
      {editing && (
        <ScheduledForm recipients={recipients} templates={templates} item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </Card>
  );
}

function ScheduledForm({ recipients, templates, item, onClose }: { recipients: Recipient[]; templates: Template[]; item?: Scheduled; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [title, setTitle] = useState(item?.title ?? '');
  const [frequency, setFrequency] = useState<z.infer<typeof reportFrequency>>(item?.frequency ?? 'WEEKLY');
  const [chosen, setChosen] = useState<string[]>(item?.recipients ?? []);
  const [template, setTemplate] = useState<string>(item?.template ?? STANDARD.value);
  const names = recipients.filter((person) => chosen.includes(person.id)).map((person) => fullName(person.name));
  const submit = () =>
    confirm({
      title: item ? 'Enregistrer ce rapport programmé ?' : 'Programmer ce rapport ?',
      body: 'Il part par e-mail à chaque destinataire, avec les chiffres que ses droits lui donnent à voir et leur détail en CSV.',
      confirmLabel: item ? 'Enregistrer' : 'Programmer',
      details: [
        { k: 'Rapport', v: title.trim() },
        { k: 'Envoi', v: REPORT_FREQUENCY_LABELS[frequency] },
        { k: 'Modèle', v: templates.find((entry) => entry.id === template)?.name ?? STANDARD.label },
        { k: 'Destinataires', v: names.join(', ') },
      ],
      onConfirm: async () => {
        const body = { title: title.trim(), frequency, recipients: chosen, template: template === STANDARD.value ? null : template };
        if (item) await change(`/reports/scheduled/${item.id}/settings`, { method: 'PUT', body });
        else await change('/reports/scheduled', { body, schema: z.object({ id: z.string() }) });
        toast({ message: item ? 'Rapport programmé enregistré.' : 'Rapport programmé.' });
        onClose();
      },
    });
  return (
    <Sheet
      title={item ? 'Modifier le rapport programmé' : 'Nouveau rapport programmé'}
      onClose={onClose}
      foot={<Button label={item ? 'Enregistrer' : 'Programmer'} disabled={!title.trim() || !chosen.length} onPress={submit} />}
    >
      <Field label="Nom du rapport" value={title} maxLength={SCHEDULED_TITLE_MAX} onChangeText={setTitle} />
      <Select label="Envoi" value={frequency} options={FREQUENCIES} onChange={setFrequency} />
      <Select
        label="Modèle"
        value={template}
        options={[STANDARD, ...templates.map((entry) => ({ value: entry.id, label: entry.name }))]}
        onChange={setTemplate}
      />
      <View>
        <Txt kind="heading">Destinataires</Txt>
        <Txt kind="small">Collaborateurs du cabinet seulement.</Txt>
        {recipients.map((person) => (
          <Toggle
            key={person.id}
            label={fullName(person.name)}
            description={person.role}
            value={chosen.includes(person.id)}
            onChange={(next) => setChosen((list) => (next ? [...list, person.id] : list.filter((id) => id !== person.id)))}
          />
        ))}
      </View>
    </Sheet>
  );
}
