import {
  isFirmIdentity,
  isLetterMode,
  isMaintenanceSwitch,
  isServiceMode,
  MAINTENANCE_MAX_DAYS,
  MAINTENANCE_SCHEDULE,
  MAINTENANCE_SWITCH,
  maintenanceInstant,
  maintenanceMoment,
  SERVICE_MODES,
  settingProblems,
  turnsOn,
  settingsSection,
  type SettingsSection,
  type SettingTable,
} from '@legarec/contracts';
import { api, ApiError, saveFile } from '@legarec/platform';
import {
  Badge,
  Bouton,
  Carte,
  Champ,
  ChampDateHeure,
  EtatListe,
  PAGE_SIZES,
  Pagination,
  Reglage,
  Statut,
  Tableau,
  useConfirm,
  useToast,
  explained,
} from '@legarec/ui';
import { Fragment, useState } from 'react';
import { useApi, useChange } from '../../app/data';
import { toCsv } from '../../shared/csv';
import layout from '@legarec/ui/layout.module.css';
import { MembersCard } from '../team/MembersCard';
import { TemplatesCard } from '../templates/TemplatesCard';
import { AiJournalCard } from './AiJournalCard';
import { AI_BLOCKS, AiSection } from './AiSection';
import { ExtensionsCard } from './ExtensionsCard';
import { GdprRegistryCard } from './GdprRegistryCard';
import { BodaccScaleCards } from './BodaccScaleCards';
import { ContactHoursCard } from './ContactHoursCard';
import { FIRM_BLOCKS, FirmCard } from './FirmCards';
import { InterestRatesCard } from './InterestRatesCard';
import { CommissionSwitchCard } from './CommissionSwitchCard';
import { ScenariosCard } from './ScenariosCard';
import { MailboxesCard } from './MailboxesCard';
import { RolesSection } from './RolesSection';
import { SecretsCard } from './SecretsCard';
import { MailboxesState, isServicePage, ServiceGuide, ServiceState } from './ServiceCards';
import { TelephonyChoices } from './TelephonyChoices';
import { ApiKeysCard } from './ApiKeysCard';
import { ServiceAccountsCard } from './ServiceAccountsCard';
import { SignatureCard } from './SignatureCard';
import css from './Settings.module.css';

/** An example of the value expected, for the text settings that are empty until the firm types them. */
const PLACEHOLDERS: Record<string, string> = {
  instance: 'https://votre-cabinet.3cx.fr',
  'base-url': 'https://exemple.endpoints.ovh.net/v1',
  fast: 'Nom exact chez le fournisseur',
  advanced: 'Nom exact chez le fournisseur',
  'transcription-model': 'whisper-large-v3',
  'price-input': '0.40',
  'price-output': '1.60',
  'price-transcription': '0.01',
  bucket: 'legarec-documents',
  message: 'Par exemple : mise à jour annuelle, merci de votre patience.',
  insurance: 'Assureur, numéro de contrat',
  mediator: 'Nom du médiateur, adresse de son site',
  retention: 'Par exemple : un an après notre dernier échange.',
};
/** Mode maintenance (17/12/2026): its dates are picked in a calendar. */
const DATE_FIELDS = ['startsAt', 'endsAt'];
const DAY_MS = 86_400_000;

export function SectionBody({ scope, id, label }: { scope: string; id: string; label: string }) {
  const path = `/settings/${scope}/${id}`;
  const { data, error, refetch } = useApi(settingsSection, path);
  const change = useChange();
  const toast = useToast();
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const confirm = useConfirm();
  if (!data)
    return (
      <Carte padding="none">
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </Carte>
    );
  const fields = data.blocks.flatMap((item) => item.fields);
  const before = Object.fromEntries(fields.filter((item) => item.id in draft).map((item) => [item.id, item.kind === 'switch' ? item.checked : item.value]));
  const dirty = Object.keys(draft).some((key) => draft[key] !== before[key]);
  const set = (key: string, value: string | boolean) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setProblems({});
  };
  const changed = Object.fromEntries(Object.entries(draft).filter(([key, value]) => value !== before[key]));
  const identity = Object.keys(changed).filter((key) => scope === 'firm' && isFirmIdentity(id, key));
  const modeKey = Object.keys(changed).find((key) => scope === 'firm' && isLetterMode(id, key));
  const mode = modeKey === undefined ? null : String(changed[modeKey]);
  // The modes of the services, in Paramètres techniques (07/12/2026): each one confirmed with its summary.
  const services = Object.keys(changed).filter((key) => scope === 'techniques' && isServiceMode(id, key));
  const aiPage = scope === 'firm' && id === 'ia';
  const askSave = () => {
    const found = settingProblems(data, changed);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    // Mode maintenance (12/12/2026): it closes Legarec to the others, or opens it again.
    const maintenance = Object.keys(changed).find((key) => scope === 'techniques' && isMaintenanceSwitch(id, key));
    if (maintenance !== undefined) {
      const text = changed[maintenance] === true ? MAINTENANCE_SWITCH.on : MAINTENANCE_SWITCH.off;
      return confirm({
        tone: changed[maintenance] === true ? 'danger' : 'primary',
        title: text.title,
        body: text.body,
        details: [{ k: 'Mode maintenance', v: changed[maintenance] === true ? 'Activé' : 'Désactivé' }],
        confirmLabel: changed[maintenance] === true ? 'Activer le mode maintenance' : 'Rouvrir Legarec',
        onConfirm: save,
      });
    }
    // « Début programmé » (17/12/2026): closing Legarec later is confirmed as closing it now.
    const start = scope === 'techniques' && id === 'maintenance' && typeof changed.startsAt === 'string' && changed.startsAt ? changed.startsAt : null;
    if (start) {
      const end = String(draft.endsAt ?? fields.find((item) => item.id === 'endsAt')?.value ?? '');
      const automatic = Boolean(draft.autoEnd ?? fields.find((item) => item.id === 'autoEnd')?.checked);
      return confirm({
        tone: 'danger',
        title: MAINTENANCE_SCHEDULE.title,
        body: MAINTENANCE_SCHEDULE.body,
        details: [
          { k: 'Début programmé', v: capitalize(maintenanceMoment(start)) },
          { k: 'Retour prévu', v: end ? capitalize(maintenanceMoment(end)) : 'Non indiqué' },
          { k: 'Fin automatique', v: automatic && end ? 'Oui, au retour prévu' : 'Non' },
        ],
        confirmLabel: 'Programmer la maintenance',
        onConfirm: save,
      });
    }
    if (services.length > 0) {
      const on = services.filter((key) => turnsOn(changed[key]!));
      const one = services.length === 1 ? SERVICE_MODES[`${id}.${services[0]}`] : undefined;
      return confirm({
        tone: on.length > 0 ? 'danger' : 'primary',
        title: one ? (on.length > 0 ? one.on : one.off) : 'Changer le mode de ces services ?',
        body:
          on.length > 0
            ? on.map((key) => SERVICE_MODES[`${id}.${key}`]!.body).join(' ')
            : // The licence of 3CX (19/12/2026) says what it stops; the modes say they are simulated again.
              (one?.offBody ?? 'Plus rien de réel ne partira par ce service : les envois suivants seront simulés ou en test.'),
        details: services.map((key) => ({
          k: SERVICE_MODES[`${id}.${key}`]!.label,
          v: typeof changed[key] === 'boolean' ? (changed[key] ? 'En service' : 'Coupé') : String(changed[key]),
        })),
        confirmLabel: on.length > 0 ? (one?.confirmOn ?? 'Confirmer la mise en production') : 'Confirmer',
        onConfirm: save,
      });
    }
    if (mode && identity.length === 0)
      return confirm({
        tone: 'danger',
        title: mode === 'Production' ? 'Passer les courriers en production ?' : 'Repasser les courriers en test ?',
        body:
          mode === 'Production'
            ? 'Les lettres et les LRAR seront réellement postées et facturées par MySendingBox, si le serveur est aussi en production.'
            : 'Plus aucun courrier réel ne partira : les envois suivants passeront par le compte test de MySendingBox.',
        details: [{ k: 'Mode des courriers', v: mode }],
        confirmLabel: mode === 'Production' ? 'Passer en production' : 'Repasser en test',
        onConfirm: save,
      });
    if (identity.length === 0) return void save();
    confirm({
      tone: 'danger',
      title: 'Modifier les identifiants du cabinet ?',
      body: 'Ces valeurs sont affichées aux débiteurs et sur les factures. Vérifiez chaque caractère : un IBAN erroné détourne les paiements.',
      details: [...identity, ...(modeKey === undefined ? [] : [modeKey])].map((key) => ({
        k: fields.find((item) => item.id === key)?.label ?? key,
        v: String(draft[key]),
      })),
      confirmLabel: 'Enregistrer ces identifiants',
      onConfirm: save,
    });
  };
  const undo = (version: number, former: Record<string, string | boolean>) =>
    change(`${path}?version=${version}`, { method: 'PUT', body: former }).catch((failure: unknown) =>
      toast({
        message:
          failure instanceof ApiError && failure.status === 409
            ? 'Cette section vient d’être modifiée par quelqu’un d’autre : rien n’a été annulé.'
            : 'L’annulation n’a pas abouti.',
        tone: 'danger',
      }),
    );
  const save = async () => {
    setSaving(true);
    try {
      await change(`${path}?version=${data.version}`, { method: 'PUT', body: changed });
      setDraft({});
      const saved = identity.length > 0 || mode !== null || services.length > 0 ? null : await api(settingsSection, path).catch(() => null);
      toast({
        message: `« ${label} » enregistré.`,
        // Bank details and the mode of the letters are only changed through their own confirmation.
        undo: saved ? () => void undo(saved.version, before) : undefined,
      });
    } catch (failure) {
      toast(
        failure instanceof ApiError && failure.status === 409
          ? { message: 'Cette section vient d’être modifiée par quelqu’un d’autre. Vérifiez les valeurs, puis réessayez.', tone: 'danger' }
          : { message: 'L’enregistrement n’a pas abouti. Vos modifications sont conservées à l’écran : réessayez.' },
      );
    } finally {
      setSaving(false);
    }
  };
  // Téléphonie (19/12/2026): its mode and licence are cards; the options that nothing reads are no longer offered.
  const telephony = scope === 'techniques' && id === 'telephonie';
  return (
    <div className={layout.stack}>
      {fields.length > 0 && data.canEdit && !dirty && <Statut label="Tout est à jour" tone="success" />}
      {/* Courriers, SMS and Banque (19/12/2026): where the service stands above its settings, how it works under them. */}
      {scope === 'techniques' && isServicePage(id) && <ServiceState page={id} data={data} />}
      {id === 'users' && <MembersCard />}
      {/* Rôles et permissions (13/12/2026): its own page, from packages/contracts/src/permissions.ts; the flat table of the
          catalogue stays for the API and the simulations. */}
      {scope === 'firm' && id === 'roles' && <RolesSection />}
      {id === 'modeles' && <TemplatesCard />}
      {id === 'secrets' && <SecretsCard canEdit={data.canEdit} />}
      {id === 'integrations' && (
        <>
          <ApiKeysCard canEdit={data.canEdit} />
          <ServiceAccountsCard canEdit={data.canEdit} />
        </>
      )}
      {id === 'boites' && (
        <>
          <MailboxesState />
          <MailboxesCard canEdit={data.canEdit} />
        </>
      )}
      {/* Paramètres › Assistant IA (13/12/2026): its state, then its features beside the guards and the budget. */}
      {aiPage && (
        <AiSection
          blocks={data.blocks}
          valueOf={(fieldId, saved) => String(draft[fieldId] ?? saved)}
          checkedOf={(fieldId, saved) => Boolean(draft[fieldId] ?? saved)}
          problems={problems}
          disabled={!data.canEdit}
          onChange={set}
        />
      )}
      {scope === 'firm' && id === 'scenarios' && <ScenariosCard />}
      {data.blocks.map((item) => {
        if (aiPage && AI_BLOCKS.includes(item.id)) return null;
        const sends = item.id === 'call-hours' ? data.blocks.find((other) => other.id === 'send-hours') : undefined;
        if (sends)
          return (
            <ContactHoursCard
              key={item.id}
              calls={item}
              sends={sends}
              valueOf={(fieldId, saved) => String(draft[fieldId] ?? saved)}
              problems={problems}
              disabled={!data.canEdit}
              onChange={set}
            />
          );
        if (scope === 'firm' && id === 'cabinet' && FIRM_BLOCKS.includes(item.id))
          return (
            <FirmCard
              key={item.id}
              block={item}
              fields={data.blocks.flatMap((other) => other.fields)}
              valueOf={(fieldId, saved) => String(draft[fieldId] ?? saved)}
              problems={problems}
              disabled={!data.canEdit}
              onChange={set}
            />
          );
        if (telephony && item.id === 'calls') return null;
        if (item.id === 'send-hours' && data.blocks.some((other) => other.id === 'call-hours')) return null;
        return (
          <Fragment key={item.id}>
            {telephony && (
              <TelephonyChoices fields={item.fields} valueOf={(fieldId, saved) => String(draft[fieldId] ?? saved)} disabled={!data.canEdit} onChange={set} />
            )}
            <Carte title={item.title} {...explained(item.description)} padding="none">
              {(telephony ? item.fields.filter((field) => field.kind === 'value') : item.fields).map((field, index) =>
                scope === 'techniques' && id === 'maintenance' && DATE_FIELDS.includes(field.id) ? (
                  <Reglage key={field.id} first={index === 0} kind="custom" wide label={field.label} description={field.description}>
                    <ChampDateHeure
                      fieldId={`maintenance-${field.id}`}
                      label={field.label}
                      hideLabel
                      help="Heure de Paris"
                      // A return typed before 17/12/2026 (« 13/12/2026 14:30 ») is shown in the calendar too.
                      value={maintenanceInstant(String(draft[field.id] ?? field.value))?.toISOString() ?? ''}
                      min={new Date().toISOString()}
                      max={new Date(
                        (field.id === 'endsAt'
                          ? Date.parse(String(draft.startsAt ?? fields.find((other) => other.id === 'startsAt')?.value ?? '')) || Date.now()
                          : Date.now()) +
                          MAINTENANCE_MAX_DAYS * DAY_MS,
                      ).toISOString()}
                      disabled={!data.canEdit}
                      error={problems[field.id]}
                      onChange={(value) => set(field.id, value)}
                    />
                  </Reglage>
                ) : (
                  <Reglage
                    key={field.id}
                    first={index === 0}
                    kind={field.kind}
                    label={field.label}
                    description={field.description}
                    value={String(draft[field.id] ?? field.value)}
                    checked={Boolean(draft[field.id] ?? field.checked)}
                    options={id === 'relances' && item.id === 'limits' ? limitOptions(field) : field.options}
                    narrow={field.kind === 'select' && (item.id === 'limits' || field.options.every((option) => option.length <= 10))}
                    locked={field.locked}
                    placeholder={PLACEHOLDERS[field.id]}
                    disabled={!data.canEdit || (field.locked && field.kind === 'text')}
                    status={field.status ?? undefined}
                    statusTone={field.statusTone}
                    error={problems[field.id]}
                    onChange={(value) => set(field.id, value)}
                    onToggle={(value) => set(field.id, value)}
                  />
                ),
              )}
            </Carte>
            {/* The rates come right after « Intérêts de retard », which they feed. */}
            {id === 'regles' && item.id === 'fees' && <InterestRatesCard />}
          </Fragment>
        );
      })}
      {scope === 'techniques' && isServicePage(id) && !telephony && <ServiceGuide page={id} />}
      {/* The score drawn from the BODACC, in detail (19/12/2026), under its switch. */}
      {scope === 'techniques' && id === 'bodacc' && <BodaccScaleCards />}
      {/* « Signature des courriers » (questions 308 and 378): after the identity of the firm and its mode of letters. */}
      {scope === 'firm' && id === 'cabinet' && <SignatureCard />}
      {/* « Date de bascule » of the commission (17/12/2026): its own card, the Director alone changes it. */}
      {scope === 'firm' && id === 'facturation' && <CommissionSwitchCard />}
      {id === 'rgpd' && <GdprRegistryCard />}
      {data.tables.map((item) =>
        scope === 'firm' && id === 'roles' ? null : id === 'audit' ? (
          <AuditTable key={item.id} table={item} />
        ) : item.id === 'extensions' ? (
          <ExtensionsCard key={item.id} title={item.title} description={item.description} />
        ) : item.id === 'ai-log' ? (
          <AiJournalCard key={item.id} title={item.title} description={item.description} />
        ) : (
          <StaticTable key={item.id} table={item} />
        ),
      )}
      {/* Téléphonie (19/12/2026): the extensions of the team before the explanations. */}
      {telephony && <ServiceGuide page={id} />}
      {(scope === 'firm' && id === 'roles' ? [] : data.notes).map((note) => (
        <p key={note} role="note" className={layout.notice}>
          {note}
        </p>
      ))}
      {dirty && (
        <div role="status" className={css.bar}>
          <span>Modifications non enregistrées dans « {label} »</span>
          <span className={layout.inline}>
            <Bouton
              label="Annuler"
              variant="dark"
              size="sm"
              disabled={saving}
              onPress={() => {
                setDraft({});
                setProblems({});
              }}
            />
            <Bouton label="Enregistrer" size="sm" loading={saving} onPress={askSave} />
          </span>
        </div>
      )}
    </div>
  );
}

/** A contact limit read as it counts (03/12/2026): « 1 par semaine », « 2 par mois »…, smallest first; the value stays the number. */
function limitOptions(field: SettingsSection['blocks'][number]['fields'][number]) {
  const per = /mois/u.test(field.description) ? 'par mois' : 'par semaine';
  return [...field.options].sort((a, b) => Number(a) - Number(b)).map((value) => ({ value, label: `${value} ${per}` }));
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const cellText = (cell: SettingTable['rows'][number][number]) => (typeof cell === 'string' ? cell : cell.text);

/** A fixed list of a settings section; `long` (the audit journal) keeps its scroll box and sticky headers. */
export function StaticTable({ table, long = false }: { table: SettingTable; long?: boolean }) {
  return (
    <Carte title={table.title} description={table.description} padding="none">
      <Tableau
        caption={table.title}
        hideCaption
        bordered={false}
        sticky={long}
        narrowCards
        rows={table.rows.map((cells, index) => ({ id: String(index), cells }))}
        rowId={(row) => row.id}
        columns={table.columns.map((label, index) => ({
          key: String(index),
          label,
          render: (row: { cells: SettingTable['rows'][number] }) => {
            const cell = row.cells[index] ?? '';
            return typeof cell === 'string' ? cell : <Badge label={cell.text} tone={cell.tone} />;
          },
        }))}
      />
    </Carte>
  );
}

/** « Validations » finds « soumis à validation » as well as « validé » (13/12/2026). */
const AUDIT_KINDS: Record<string, RegExp> = { Connexions: /connexion/i, Validations: /valid/i, Exports: /export/i, Comptes: /compte/i };

/**
 * The 500 latest actions, by pages of 25 (13/12/2026: the whole journal in one table was too long to read); a cell left empty
 * (nobody on whose behalf) shows a dash, as a missing address does. The export takes every line of the filter, all pages.
 */
function AuditTable({ table }: { table: SettingTable }) {
  const [who, setWho] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(PAGE_SIZES[0]);
  const people = [...new Set(table.rows.map((row) => cellText(row[1] ?? '')))].sort((a, b) => a.localeCompare(b, 'fr'));
  const rows = table.rows.filter((row) => (!who || cellText(row[1] ?? '') === who) && (!kind || AUDIT_KINDS[kind]?.test(cellText(row[3] ?? ''))));
  const shown = rows.slice((page - 1) * size, page * size).map((row) => row.map((cell) => (cell === '' ? '—' : cell)));
  const filter = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };
  return (
    <div className={layout.stack}>
      <div className={layout.inline}>
        <Champ
          type="select"
          label="Filtrer par utilisateur"
          hideLabel
          value={who}
          options={[{ value: '', label: 'Tous les utilisateurs' }, ...people.map((value) => ({ value, label: value }))]}
          onChange={filter(setWho)}
        />
        <Champ
          type="select"
          label="Filtrer par type"
          hideLabel
          value={kind}
          options={[{ value: '', label: 'Toutes les actions' }, ...Object.keys(AUDIT_KINDS).map((value) => ({ value, label: value }))]}
          onChange={filter(setKind)}
        />
        <Bouton
          variant="secondary"
          size="sm"
          icon="download"
          label="Exporter (CSV)"
          onPress={() =>
            saveFile(
              new Blob(
                [
                  '﻿',
                  toCsv(
                    table.columns,
                    rows.map((row) => row.map(cellText)),
                  ),
                ],
                { type: 'text/csv;charset=utf-8' },
              ),
              'journal-audit.csv',
            )
          }
        />
      </div>
      {rows.length > 0 ? (
        <>
          <StaticTable table={{ ...table, rows: shown }} long />
          {rows.length > PAGE_SIZES[0] && (
            <Pagination
              total={rows.length}
              page={page}
              size={size}
              unit="actions"
              label="Pagination du journal d’audit"
              onPage={setPage}
              onSize={(next) => {
                setSize(next);
                setPage(1);
              }}
            />
          )}
        </>
      ) : (
        <EtatListe kind="noresult" onAction={() => (setWho(''), setKind(''), setPage(1))} />
      )}
    </div>
  );
}
