import {
  administersOffice,
  directs,
  integrationStates,
  isDirectorField,
  isFirmIdentity,
  isLetterMode,
  isMaintenanceSwitch,
  isServiceMode,
  MAINTENANCE_FIELDS,
  maintenanceInstant,
  maintenanceMoment,
  maintenanceSettingsOf,
  FIRM_EMAIL_FIELDS,
  maintenanceState,
  settledMaintenanceSection,
  settleMaintenance,
  turnsOn,
  REQUEST_BODIES,
  settingProblems,
  settingsHub,
  settingsSection,
  settingsVersionQuery,
  type SettingDefinition,
  type SettingTable,
  withIntegrationStates,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Put, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { AnyStaff, StaffOrOfficeDelegate } from '../../platform/access/access';
import { Maintenance } from '../../platform/access/maintenance';
import { requireProof } from '../../platform/access/proof';
import { auditSentence, type AuditAction } from '../../platform/audit/actions';
import { CONFIG, type Config } from '../../platform/config/config';
import { Audit } from '../../platform/audit/audit';
import { FirmCents } from '../../platform/cents';
import type { Actor } from '../../platform/database/actor';
import { Database } from '../../platform/database/database';
import { conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { capitalized, ago, moment } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { Vault } from '../vault/vault';
import { aiSetup } from '../../ai/provider';
import { readServices } from './services';
import { keyOf, SettingValues, type Scope, type Value } from './values';

type StaffActor = Extract<Actor, { kind: 'staff' }>;
/** The line of the audit of each mode of a service, put in production or back. */
const SERVICE_MODE_ACTIONS: Record<string, readonly [AuditAction, AuditAction]> = {
  'emails.mode': ['EMAILS_SET_TO_PRODUCTION', 'EMAILS_SET_TO_TEST'],
  'emails.ovh-mode': ['MAILBOXES_SET_TO_PRODUCTION', 'MAILBOXES_SET_TO_SIMULATED'],
  'courriers.mode': ['LETTER_SERVER_SET_TO_PRODUCTION', 'LETTER_SERVER_SET_TO_TEST'],
  'smspartner.mode': ['SMS_SET_TO_PRODUCTION', 'SMS_SET_TO_SIMULATED'],
  'telephonie.mode': ['TELEPHONY_SET_TO_PRODUCTION', 'TELEPHONY_SET_TO_SIMULATED'],
  'telephonie.licence': ['TELEPHONY_LICENCE_SET_TO_API', 'TELEPHONY_LICENCE_SET_TO_NO_API'],
  'banque.mode': ['BANK_FEED_SET_TO_PRODUCTION', 'BANK_FEED_SET_TO_SIMULATED'],
  'banque.pointage': ['BANK_MATCHING_SET_TO_AUTO', 'BANK_MATCHING_SET_TO_MANUAL'],
  'assistant.enabled': ['AI_SERVER_ENABLED', 'AI_SERVER_DISABLED'],
};
const body = REQUEST_BODIES.staff['PUT /settings/:scope/:id'];
const SCOPES: Record<string, Scope> = { firm: 'firm', techniques: 'technical' };
const SHOWN = 500;
/** Nobody needs the whole address of a colleague to recognise it. */
const maskedIp = (ip: string | null) => {
  if (!ip) return '—';
  const parts = ip.split('.');
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.•••.${parts[3]}` : `${ip.split(':').slice(0, 2).join(':')}:•••`;
};

@ApiTags('settings')
@Controller('staff/settings')
export class SettingsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Vault) private readonly vault: Vault,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(FirmCents) private readonly cents: FirmCents,
    @Inject(Maintenance) private readonly maintenance: Maintenance,
  ) {}

  @Get(':scope')
  @AnyStaff()
  @ApiOkResponse({ standardSchema: settingsHub })
  async hub(@Param('scope') name: string): Promise<z.infer<typeof settingsHub>> {
    const actor = currentActor() as StaffActor;
    const scope = this.scope(name, actor);
    const values = await SettingValues.read(this.database.tx);
    const status = await this.statuses(scope, values);
    return {
      canEdit: this.canEdit(scope, actor),
      groups: values.groups(scope).map(({ label, items }) => ({
        label,
        tiles: items
          .filter((item) => item.id !== 'users' || actor.role !== 'CLAIMS_OFFICER')
          .map(({ id, title, description, icon, ...item }) => ({ id, title, description, icon, status: item.status, statusTone: item.tone, ...status[id] })),
      })),
    };
  }

  @Get(':scope/:id')
  @AnyStaff()
  @ApiOkResponse({ standardSchema: settingsSection })
  async section(@Param('scope') name: string, @Param('id') id: string): Promise<z.infer<typeof settingsSection>> {
    const actor = currentActor() as StaffActor;
    const scope = this.scope(name, actor);
    // Before the values: a change made in between is refused, never overwritten.
    const version = await this.version(scope, id);
    const values = await SettingValues.read(this.database.tx);
    const found = values.section(scope, id);
    if (!found) throw notFound();
    // Mode maintenance (17/12/2026): a scheduled start or an automatic end that has come is shown as such.
    const item = scope === 'technical' && id === 'maintenance' ? settledMaintenanceSection(found) : found;
    const chosen = values.text('firm', 'cabinet', 'letters') === 'Production';
    const keys = id === 'integrations' ? await this.serviceKeys() : null;
    const services = keys ? await readServices(this.database.tx, this.config.NODE_ENV) : null;
    const letters = services?.letters ? 'production' : 'test';
    return {
      id,
      version,
      canEdit: this.canEdit(scope, actor),
      blocks: item.blocks.map((block) => ({
        ...block,
        fields: block.fields.map((field) => ({
          ...field,
          ...(keys && field.id === 'hooks' ? { value: integrationStates(keys).hooks } : {}),
          // Outside production, a service is never put in production, whatever is recorded (07/12/2026): said beside it.
          ...(scope === 'technical' &&
          this.config.NODE_ENV !== 'production' &&
          (isServiceMode(id, field.id) || (id === 'stockage' && field.id === 'bucket') || (id === 'telephonie' && field.id.startsWith('archive-')))
            ? { status: 'Sans effet hors production', statusTone: 'neutral' as const }
            : {}),
          locked: field.locked || (!directs(actor.role) && scope === 'firm' && isDirectorField(id, field.id)),
        })),
      })),
      tables: await Promise.all(
        (item.tables ?? []).map((table) => (keys && table.id === 'tools' ? withIntegrationStates(table, keys, letters, chosen) : this.table(table))),
      ),
      notes: item.notes ?? [],
    };
  }

  /** Grows with each change of the section. */
  private async version(scope: Scope, id: string): Promise<number> {
    const { _sum: sum } = await this.database.tx.setting.aggregate({ where: { key: { startsWith: `${scope}.${id}.` } }, _sum: { version: true } });
    return sum.version ?? 0;
  }

  @Put(':scope/:id')
  @StaffOrOfficeDelegate(['ADMINISTRATIVE', 'TECHNICAL'], 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async save(
    @Param('scope') name: string,
    @Param('id') id: string,
    @Body({ schema: body }) sent: z.infer<typeof body>,
    @Query({ schema: settingsVersionQuery }) { version: shown }: z.infer<typeof settingsVersionQuery>,
  ): Promise<void> {
    const { tx } = this.database;
    const actor = currentActor() as StaffActor;
    const scope = this.scope(name, actor);
    if (!this.canEdit(scope, actor)) throw forbidden();
    // One after the other: the former value that is kept is the one that is replaced.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('settings', 0))`;
    const stored = (await SettingValues.read(tx)).section(scope, id);
    if (!stored) throw notFound();
    if (shown !== (await this.version(scope, id))) throw conflict('CHANGED');
    // Mode maintenance (17/12/2026): what is changed is compared with what the screen showed, the dates settled.
    const scheduled = scope === 'technical' && id === 'maintenance';
    const now = Date.now();
    const item = scheduled ? settledMaintenanceSection(stored, now) : stored;
    const changes = this.changes(item, sent);
    const problems = settingProblems(item, Object.fromEntries(changes.map(({ field, next }) => [field, next])));
    if (Object.keys(problems).length) throw invalid({ fields: Object.keys(problems) });
    if (!changes.length) return;
    const identity = changes.filter(({ field }) => scope === 'firm' && isFirmIdentity(id, field));
    const mode = changes.find(({ field }) => scope === 'firm' && isLetterMode(id, field));
    if ((identity.length || mode) && !directs(actor.role)) throw forbidden();
    if (identity.length || mode) requireProof(actor);
    // The modes of the services (07/12/2026): whoever may change the technical settings, with a recent proof to put one
    // in production, as for the letters of the Director.
    const services = changes.filter(({ field }) => scope === 'technical' && isServiceMode(id, field));
    if (services.some(({ next }) => turnsOn(next))) requireProof(actor);
    // Mode maintenance (12/12/2026): a proof to close Legarec to the others.
    const maintenance = changes.find(({ field }) => scope === 'technical' && isMaintenanceSwitch(id, field));
    if (maintenance?.next === true) requireProof(actor);
    // « Début programmé » (17/12/2026): closing Legarec later asks the same proof as closing it now.
    const schedule = changes.find(({ field }) => scheduled && field === 'startsAt');
    if (typeof schedule?.next === 'string' && schedule.next.trim()) requireProof(actor);
    const known = new Set((await tx.setting.findMany({ where: { key: { startsWith: `${scope}.${id}.` } }, select: { key: true } })).map((row) => row.key));
    const writes = scheduled ? this.maintenanceWrites(stored, changes, now) : changes;
    for (const { field, next, former } of writes) {
      const key = keyOf(scope, id, field);
      const version = randomUUID();
      const previous = known.has(key)
        ? this.vault.sealFor({ table: 'setting_versions', id: version, column: 'previous_cipher' }, JSON.stringify(former))
        : null;
      await tx.$executeRaw`SELECT app.save_setting(${key}, ${JSON.stringify(next)}::jsonb, ${version}::uuid, ${previous})`;
    }
    // The fields by their number: neither their name nor their value is written there.
    if (identity.length) await this.audit.log({ action: 'FIRM_IDENTITY_CHANGED', params: { count: identity.length } });
    if (mode) await this.audit.log({ action: mode.next === 'Production' ? 'LETTERS_SET_TO_PRODUCTION' : 'LETTERS_SET_TO_TEST' });
    for (const { field, next } of services) await this.audit.log({ action: SERVICE_MODE_ACTIONS[`${id}.${field}`]![turnsOn(next) ? 0 : 1] });
    if (maintenance) await this.audit.log({ action: maintenance.next === true ? 'MAINTENANCE_STARTED' : 'MAINTENANCE_ENDED' });
    if (schedule)
      await this.audit.log({ action: typeof schedule.next === 'string' && schedule.next.trim() ? 'MAINTENANCE_SCHEDULED' : 'MAINTENANCE_UNSCHEDULED' });
    if (scheduled) this.maintenance.forget();
    const others = changes.length - identity.length - (mode ? 1 : 0) - services.length - (maintenance ? 1 : 0) - (schedule ? 1 : 0);
    if (others) await this.audit.log({ action: 'SETTING_CHANGED', params: { count: others } });
    // « Séparateur des centimes » (14/12/2026): the screens learn the new choice with the next answer, not 5 seconds later.
    if (scope === 'firm' && id === 'cabinet' && changes.some(({ field }) => field === 'cents')) this.cents.forget();
  }

  /**
   * What is written for a change of the maintenance (17/12/2026): the settings settled with the change, so that nothing is
   * left over (a switch turned off takes its dates with it; a start or an end that has come is written as such).
   */
  private maintenanceWrites(
    stored: SettingDefinition,
    changes: { field: string; next: Value }[],
    now: number,
  ): { field: string; next: Value; former: Value }[] {
    const fields = stored.blocks.flatMap((block) => block.fields);
    const before = maintenanceSettingsOf(fields);
    const changed = Object.fromEntries(changes.map(({ field, next }) => [field, next]));
    const after = settleMaintenance({ ...settleMaintenance(before, now), ...changed }, now, changed.enabled === false);
    return MAINTENANCE_FIELDS.flatMap((field) => (after[field] === before[field] ? [] : [{ field, next: after[field], former: before[field] }]));
  }

  private changes(item: SettingDefinition, sent: Record<string, Value>): { field: string; next: Value; former: Value }[] {
    const fields = new Map(item.blocks.flatMap((block) => block.fields).map((field) => [field.id, field]));
    return Object.entries(sent).flatMap(([id, typed]) => {
      const next = item.id === 'cabinet' && FIRM_EMAIL_FIELDS.includes(id) && typeof typed === 'string' ? typed.trim() : typed;
      const field = fields.get(id);
      if (!field || field.locked || field.kind === 'value') return [];
      const former = field.kind === 'switch' ? field.checked : field.value;
      return next === former ? [] : [{ field: id, next, former }];
    });
  }

  private scope(name: string, actor: StaffActor): Scope {
    const scope = Object.hasOwn(SCOPES, name) ? SCOPES[name] : undefined;
    if (!scope) throw notFound();
    if (scope === 'technical' && actor.role !== 'DEVELOPER' && actor.role !== 'DIRECTOR') throw forbidden();
    return scope;
  }

  private canEdit(scope: Scope, actor: StaffActor): boolean {
    const who = { role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId };
    return scope === 'technical' ? directs(actor.role) : administersOffice(who);
  }

  /** What the API knows by itself; the services tell theirs with their own lot. */
  private async statuses(scope: Scope, values: SettingValues): Promise<Record<string, { status: string; statusTone: 'neutral' | 'success' | 'warning' }>> {
    const { tx } = this.database;
    if (scope === 'firm') {
      const missing = values
        .section('firm', 'cabinet')!
        .blocks.flatMap((block) => block.fields)
        .filter((field) => field.kind === 'text' && /\[/u.test(field.value)).length;
      const active = await tx.user.count({ where: { status: 'ACTIVE' } });
      // What each tile says comes from what is recorded, never from the mockup (03/12/2026).
      const switches = (section: string, block: string) =>
        values
          .section('firm', section)!
          .blocks.find((item) => item.id === block)!
          .fields.filter((item) => item.kind === 'switch' && !item.locked);
      // The scenarios offered to new mandates and cases (13/12/2026): one without any active step is said.
      const offered = await tx.reminderScenario.findMany({ where: { hidden: false }, select: { steps: true } });
      const empty = offered.filter((row) => !Array.isArray(row.steps) || !row.steps.some((step) => (step as { active?: unknown }).active === true)).length;
      const features = switches('ia', 'features').filter((item) => item.checked).length;
      return {
        users: { status: active === 1 ? '1 compte actif' : `${active} comptes actifs`, statusTone: 'neutral' },
        scenarios: empty
          ? { status: empty === 1 ? '1 scénario sans étape active' : `${empty} scénarios sans étape active`, statusTone: 'warning' }
          : { status: `${offered.length} scénario${offered.length > 1 ? 's' : ''} proposé${offered.length > 1 ? 's' : ''}`, statusTone: 'success' },
        reversements: { status: `Fréquence : ${values.text('firm', 'reversements', 'frequency').toLowerCase()}`, statusTone: 'neutral' },
        ia: {
          status: features ? `${features} fonction${features > 1 ? 's' : ''} choisie${features > 1 ? 's' : ''}` : 'Aucune fonction choisie',
          statusTone: 'neutral',
        },
        ...(missing ? { cabinet: { status: missing === 1 ? '1 valeur à compléter' : `${missing} valeurs à compléter`, statusTone: 'warning' as const } } : {}),
      };
    }
    // What each service runs with (07/12/2026), as the worker reads it: never more than production allows.
    const services = await readServices(tx, this.config.NODE_ENV);
    const { active } = integrationStates(
      await this.serviceKeys(),
      services.letters ? 'production' : 'test',
      values.text('firm', 'cabinet', 'letters') === 'Production',
    );
    const integrations = {
      status: active ? `${active} intégration${active > 1 ? 's' : ''} active${active > 1 ? 's' : ''}` : 'Aucune intégration active',
      statusTone: active ? ('success' as const) : ('warning' as const),
    };
    const last = await tx.auditEntry.findFirst({ select: { occurredAt: true }, orderBy: { occurredAt: 'desc' } });
    const said = (on: boolean, yes: string, no: string) =>
      on ? { status: yes, statusTone: 'success' as const } : { status: no, statusTone: 'warning' as const };
    return {
      integrations,
      courriers: said(services.letters, 'Serveur en production', 'Serveur en test · aucun courrier réel'),
      smspartner: said(services.sms, 'En production', 'Simulés · aucun SMS ne part'),
      // The public site (26/12/2026): its form writes by Resend, so for real only in production.
      site: !values.section('technical', 'site')!.blocks.some((block) => block.fields.some((field) => field.id === 'form' && field.checked))
        ? { status: 'Formulaire coupé', statusTone: 'warning' as const }
        : said(services.resend, 'Formulaire en service', 'E-mails en test · aucun message ne part'),
      telephonie: said(
        services.telephony,
        services.telephonyApi ? 'En production' : 'En production · licence 4 postes, sans clé d’API',
        'Simulée · rien n’est demandé à 3CX',
      ),
      assistant: said(aiSetup(services.ai) !== null, 'En service', 'Coupé'),
      ...this.maintenanceStatus(values),
      // The files stay on the disk of the server; with a bucket, the worker keeps a copy of them there (13/12/2026).
      stockage: services.bucket
        ? { status: 'Disque du serveur · copie chez OVHcloud', statusTone: 'success' as const }
        : { status: 'Disque du serveur', statusTone: 'neutral' as const },
      ...(last ? { audit: { status: `Dernière action ${ago(last.occurredAt)}`, statusTone: 'neutral' as const } } : {}),
    };
  }

  /** The tile of the maintenance (17/12/2026): on, scheduled, or nothing said. */
  private maintenanceStatus(values: SettingValues): Record<string, { status: string; statusTone: 'neutral' | 'warning' }> {
    const fields = values.section('technical', 'maintenance')?.blocks.flatMap((block) => block.fields) ?? [];
    const settings = maintenanceSettingsOf(fields);
    if (maintenanceState(settings).on) return { maintenance: { status: 'En cours', statusTone: 'warning' } };
    const start = settings.startsAt ? maintenanceInstant(settings.startsAt) : null;
    return start && start.getTime() > Date.now()
      ? { maintenance: { status: `Programmée ${maintenanceMoment(start.toISOString())}`, statusTone: 'warning' } }
      : {};
  }

  /** The names of the service keys typed in Secrets and not revoked: never a value (the technical scope is the Director's and the Developer's). */
  private async serviceKeys(): Promise<Set<string>> {
    const rows = await this.database.tx.vaultSecret.findMany({ where: { kind: 'SERVICE', status: { not: 'REVOKED' } }, select: { name: true } });
    return new Set(rows.map((row) => row.name));
  }

  private async table(table: SettingTable): Promise<SettingTable> {
    const { tx } = this.database;
    if (table.id === 'extensions') {
      const people = await tx.user.findMany({
        where: { extension: { not: null }, status: 'ACTIVE' },
        select: { firstName: true, lastName: true, extension: true },
        orderBy: { extension: 'asc' },
      });
      return { ...table, rows: people.map((person) => [`${person.firstName} ${person.lastName}`, person.extension!, '—', '—']) };
    }
    if (table.id === 'audit') {
      const entries = await tx.$queryRaw<
        { occurred_at: Date; actor_label: string; behalf: string | null; action: string; params: Record<string, unknown>; ip: string | null }[]
      >`
        SELECT a.occurred_at, a.actor_label, u.first_name || ' ' || u.last_name AS behalf, a.action, a.params, host(a.ip) AS ip
        FROM audit_log a LEFT JOIN users u ON u.id = a.on_behalf_of_id ORDER BY a.occurred_at DESC LIMIT ${SHOWN}`;
      return {
        ...table,
        rows: entries.map((entry) => [
          moment(entry.occurred_at),
          entry.actor_label,
          entry.behalf ?? '',
          capitalized(auditSentence(entry.action, entry.params)),
          maskedIp(entry.ip),
        ]),
      };
    }
    return table;
  }
}
