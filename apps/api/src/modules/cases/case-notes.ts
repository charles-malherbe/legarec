import { creditorRequestAsked, creditorRequestSuggestion } from '@legarec/contracts';
import { Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiConflictResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { aiSettings } from '../../ai/ai.jobs';
import { CASE_NOTE_FEATURE, conversationOf } from '../../ai/case-note.jobs';
import { caseNoteDraft } from '../../ai/prompts/case-note';
import { ActsOnCases } from '../../platform/access/access';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database, type Transaction } from '../../platform/database/database';
import { ApiError, conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { readAiSetup } from '../settings/services';
import { SettingValues } from '../settings/values';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** As the other drafts of the assistant: the budget is the firm's. */
const DRAFTS_PER_HOUR = 20;
const plain = (text: string) => text.replace(/\s+/gu, ' ').trim();

/** The summary kept as it was, changed, or left aside: said in the journal of the assistant, once. An unknown one says nothing. */
export async function noteDraftDecided(tx: Transaction, caseId: string, draft: { id: string; applied: boolean }, text: string): Promise<void> {
  if (!UUID.test(draft.id)) return;
  const where = { askId: draft.id, caseId, feature: 'CASE_NOTE_DRAFT', outcome: 'SUGGESTED', decision: 'PENDING' } as const;
  const found = await tx.aiSuggestion.findFirst({ where, select: { output: true } });
  if (!found) return;
  const proposed = caseNoteDraft.safeParse(found.output);
  const same = proposed.success && plain(proposed.data.text) === plain(text);
  await tx.aiSuggestion.updateMany({ where, data: { decision: !draft.applied ? 'IGNORED' : same ? 'ACCEPTED' : 'MODIFIED' } });
}

/** « Résumer la conversation avec l'IA » in « Ajouter une note » (29/12/2026): proposed only, the note is added by a colleague. */
@ApiTags('cases')
@Controller('staff/cases/:id/notes/ai-draft')
export class CaseNoteDraftsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** The case, known to the caller (404 otherwise) and theirs to act on (403 otherwise). */
  private async writable(id: string): Promise<{ id: string; creditorId: string; closed: boolean }> {
    const { tx } = this.database;
    const found = await tx.case.findFirst({ where: { id }, select: { id: true, creditorId: true, officerId: true, closedOn: true } });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    if (row?.may !== true) throw forbidden();
    return { id: found.id, creditorId: found.creditorId, closed: found.closedOn !== null };
  }

  /** The task carries identifiers only; the worker reads the conversation with the rights of who asks. Twenty an hour each. */
  @Post()
  @ActsOnCases()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: creditorRequestAsked })
  @ApiConflictResponse({ description: 'AI_OFF, CASE_CLOSED, NO_CONVERSATION' })
  async ask(@Param('id') id: string): Promise<{ id: string }> {
    const { tx } = this.database;
    const found = await this.writable(id);
    if (found.closed) throw conflict('CASE_CLOSED');
    const on = !!(await readAiSetup(tx, this.config.NODE_ENV)) && aiSettings(await SettingValues.read(tx), CASE_NOTE_FEATURE).on;
    if (!on) throw new ApiError(409, 'AI_OFF');
    if ((await conversationOf(tx, found.id)).length === 0) throw conflict('NO_CONVERSATION');
    const by = (currentActor() as { userId: string }).userId;
    await this.limits.take({ name: 'ai-case-note', max: DRAFTS_PER_HOUR, seconds: 3600 }, by);
    await tx.caseNoteAsk.deleteMany({});
    const made = await tx.caseNoteAsk.create({ data: { caseId: found.id, creditorId: found.creditorId }, select: { id: true } });
    await this.outbox.add({ queue: 'ai', name: 'case-note-draft', payload: { ask: made.id, by } });
    return made;
  }

  /** The summary asked: waiting until the worker answered, then what it wrote. */
  @Get(':askId')
  @ActsOnCases()
  @ApiOkResponse({ standardSchema: creditorRequestSuggestion })
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async draft(@Param('id') id: string, @Param('askId') askId: string): Promise<z.infer<typeof creditorRequestSuggestion>> {
    const { tx } = this.database;
    const found = await this.writable(id);
    if (!UUID.test(askId)) throw notFound();
    const last = await tx.aiSuggestion.findFirst({ where: { askId, caseId: found.id, feature: 'CASE_NOTE_DRAFT' }, select: { outcome: true, output: true } });
    if (!last) {
      if ((await tx.caseNoteAsk.count({ where: { id: askId, caseId: found.id } })) === 1) return { waiting: true, last: null };
      throw notFound();
    }
    const parsed = caseNoteDraft.safeParse(last.output);
    return { waiting: false, last: { outcome: last.outcome, text: last.outcome === 'SUGGESTED' && parsed.success ? parsed.data.text : null } };
  }
}
