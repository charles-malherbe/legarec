import { settingProblems, settingsSection, type SettingsSection } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { open } from '../../lib/open';
import { RefusedError } from '../../lib/refusals';
import { failureText, useConfirm, useToast } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { Badge, Button, Card, Empty, Failure, Loading, Notice, Txt } from '../../ui/kit';
import { ForDirector } from '../Page';
import { TemplatesCard } from '../templates/TemplatesCard';
import { useKeepTyped } from '../useKeepTyped';
import { ApiKeysCard } from './ApiKeysCard';
import { AiJournalCard } from './AiJournalCard';
import { AiSection } from './AiSection';
import { AuditTable, StaticTable } from './Tables';
import { BodaccScale } from './BodaccScale';
import { CommissionSwitchCard } from './CommissionSwitchCard';
import { ExtensionsCard } from './ExtensionsCard';
import { BlockCard, HoursCard, MomentRow, SettingRow } from './Fields';
import { FIRM_BLOCKS, FirmCard } from './FirmCard';
import { changesOf, questionOf, type Block, type Scope, type SectionForm, type Values } from './form';
import { GdprRegistryCard } from './GdprRegistryCard';
import { Guides } from './Guides';
import { InterestRatesCard } from './InterestRatesCard';
import { MailboxesCard } from './MailboxesCard';
import { RolesSection } from './RolesSection';
import { ScenariosCard } from './ScenariosCard';
import { SecretsCard, ServiceAccountsCard } from './SecretsCard';
import { MailboxesState, ServiceState } from './ServiceState';
import { SignatureCard } from './SignatureCard';
import { TelephonyChoices } from './TelephonyChoices';

const LOST = 'Cette section vient d’être modifiée par quelqu’un d’autre';
const FAILED = 'L’enregistrement n’a pas abouti. Vos modifications sont conservées à l’écran : réessayez.';
const isMoved = (error: unknown) => error instanceof ApiError && error.status === 409;

/** One section of Paramètres: its settings, saved together, and the cards that go with them. */
export function Section({ scope, id, title, description, readOnly }: { scope: Scope; id: string; title: string; description: string; readOnly?: string }) {
  const path = `/settings/${scope}/${id}`;
  const { data, error, isRefetching, refetch } = useApi(settingsSection, path);
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [draft, setDraft] = useState<Values>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const fields = data?.blocks.flatMap((block) => block.fields) ?? [];
  const { changed, former } = changesOf(fields, draft);
  const dirty = Object.keys(changed).length > 0;
  useKeepTyped(dirty);
  const forget = () => {
    setDraft({});
    setProblems({});
  };

  const save = async (undoable: boolean) => {
    if (!data) return;
    try {
      await change(`${path}?version=${data.version}`, { method: 'PUT', body: changed });
    } catch (failure) {
      if (isMoved(failure)) throw new RefusedError(`${LOST}. Vérifiez les valeurs, puis réessayez.`);
      throw failure instanceof ApiError && failure.code === 'PROOF_REQUIRED' ? failure : new RefusedError(FAILED);
    }
    setDraft({});
    const saved = undoable ? await api(settingsSection, path).catch(() => null) : null;
    const undo = (version: number) =>
      change(`${path}?version=${version}`, { method: 'PUT', body: former }).catch((failure: unknown) =>
        toast({ tone: 'danger', message: isMoved(failure) ? `${LOST} : rien n’a été annulé.` : 'L’annulation n’a pas abouti.' }),
      );
    toast({ message: `« ${title} » enregistré.`, undo: saved ? () => void undo(saved.version) : undefined });
  };
  const ask = async () => {
    if (!data) return;
    const found = settingProblems(data, changed);
    setProblems(found);
    if (Object.keys(found).length > 0) return toast({ tone: 'danger', message: 'Une valeur est à corriger : elle est signalée dans la page.' });
    const { question, undoable } = questionOf(scope, id, fields, changed);
    if (question) return confirm({ ...question, onConfirm: () => save(undoable) });
    setSaving(true);
    try {
      await save(undoable);
    } catch (failure) {
      toast({ tone: 'danger', message: failureText(failure) });
    } finally {
      setSaving(false);
    }
  };

  const form: SectionForm = {
    fields,
    text: (field) => String(draft[field] ?? fields.find((item) => item.id === field)?.value ?? ''),
    checked: (field) => Boolean(draft[field] ?? fields.find((item) => item.id === field)?.checked),
    problems,
    disabled: !data?.canEdit || saving,
    set: (field, value) => {
      setDraft((current) => ({ ...current, [field]: value }));
      setProblems({});
    },
  };
  return (
    <FormPage
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      foot={
        dirty && (
          <>
            <Txt kind="small">Modifications non enregistrées dans « {title} »</Txt>
            <Button label="Enregistrer" busy={saving} onPress={() => void ask()} />
            <Button label="Annuler" look="secondary" disabled={saving} onPress={forget} />
          </>
        )
      }
    >
      {scope === 'firm' && <ForDirector />}
      <View>
        <Txt kind="title">{title}</Txt>
        <Txt color="text-2">{description}</Txt>
      </View>
      {readOnly && (
        <>
          <Notice tone="neutral" title="Lecture seule" text={readOnly} />
          <Button look="link" label="En savoir plus sur les rôles" onPress={() => open('/parametres/roles')} />
        </>
      )}
      {data ? (
        <>
          {fields.length > 0 && data.canEdit && !dirty && <Badge label="Tout est à jour" tone="success" />}
          <Parts scope={scope} id={id} data={data} form={form} />
        </>
      ) : error ? (
        <Failure error={error} onRetry={() => void refetch()} />
      ) : (
        <Loading />
      )}
    </FormPage>
  );
}

interface PartsProps {
  scope: Scope;
  id: string;
  data: SettingsSection;
  form: SectionForm;
}
/** In the order of the web portal: where the service stands, its settings, then what goes with them. */
function Parts({ scope, id, data, form }: PartsProps) {
  const technical = scope === 'techniques';
  if (!technical && id === 'roles') return <RolesSection />;
  const ai = !technical && id === 'ia';
  return (
    <>
      {technical && <ServiceState page={id} data={data} />}
      {!technical && id === 'users' && <Accounts />}
      {!technical && id === 'modeles' && <TemplatesCard />}
      {technical && id === 'secrets' && <SecretsCard />}
      {technical && id === 'integrations' && <ApiKeysCard />}
      {technical && id === 'integrations' && <ServiceAccountsCard />}
      {technical && id === 'boites' && (
        <>
          <MailboxesState />
          <MailboxesCard canEdit={data.canEdit} />
        </>
      )}
      {!technical && id === 'scenarios' && <ScenariosCard />}
      {ai ? (
        <AiSection blocks={data.blocks} form={form} />
      ) : (
        data.blocks.map((block) => <BlockPart key={block.id} scope={scope} id={id} block={block} form={form} />)
      )}
      {technical && id !== 'telephonie' && <Guides page={id} />}
      {technical && id === 'bodacc' && <BodaccScale />}
      {!technical && id === 'cabinet' && <SignatureCard />}
      {!technical && id === 'facturation' && <CommissionSwitchCard />}
      {!technical && id === 'rgpd' && <GdprRegistryCard />}
      {data.tables.map((table) =>
        id === 'audit' ? (
          <AuditTable key={table.id} table={table} />
        ) : table.id === 'extensions' ? (
          <ExtensionsCard key={table.id} title={table.title} description={table.description} />
        ) : table.id === 'ai-log' ? (
          <AiJournalCard key={table.id} title={table.title} description={table.description} />
        ) : (
          <StaticTable key={table.id} table={table} />
        ),
      )}
      {technical && id === 'telephonie' && <Guides page={id} />}
      {data.notes.map((note) => (
        <Notice key={note} tone="neutral" text={note} />
      ))}
      {data.blocks.length + data.tables.length + data.notes.length === 0 && !KNOWN.has(id) && <Empty title="Rien à régler ici" />}
    </>
  );
}
/** The sections made of their own cards alone. */
const KNOWN = new Set(['users', 'modeles', 'boites', 'facturation']);

function BlockPart({ scope, id, block, form }: { scope: Scope; id: string; block: Block; form: SectionForm }) {
  if (block.id === 'call-hours' || block.id === 'send-hours') return <HoursCard block={block} form={form} />;
  if (scope === 'firm' && id === 'cabinet' && FIRM_BLOCKS.includes(block.id)) return <FirmCard block={block} form={form} />;
  if (scope === 'techniques' && id === 'telephonie') {
    // The options that nothing reads are no longer offered (19/12/2026); the mode and the licence are cards.
    if (block.id === 'calls') return null;
    return (
      <>
        <TelephonyChoices block={block} form={form} />
        <BlockCard block={block} form={form} fields={block.fields.filter((field) => field.kind === 'value')} />
      </>
    );
  }
  if (scope === 'techniques' && id === 'maintenance')
    return (
      <Card title={block.title}>
        {!!block.description && <Txt kind="small">{block.description}</Txt>}
        {block.fields.map((field) =>
          field.id === 'startsAt' || field.id === 'endsAt' ? (
            <MomentRow key={field.id} field={field} form={form} />
          ) : (
            <SettingRow key={field.id} field={field} form={form} />
          ),
        )}
      </Card>
    );
  return (
    <>
      <BlockCard block={block} form={form} />
      {/* The rates come right after « Intérêts de retard », which they feed. */}
      {id === 'regles' && block.id === 'fees' && <InterestRatesCard />}
    </>
  );
}

const Accounts = () => (
  <Card title="Collaborateurs">
    <Txt>Les comptes de l’équipe, les accès des créanciers et les invitations se gèrent dans Équipe.</Txt>
    <Button look="secondary" icon="users" label="Ouvrir Équipe" onPress={() => open('/equipe')} />
  </Card>
);
