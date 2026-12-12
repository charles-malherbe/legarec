import { contactHours } from '@legarec/contracts';
import { Keyring } from '../../platform/crypto/keyring';
import { databaseCode } from '../../platform/database/codes';
import type { Transaction } from '../../platform/database/database';
import { dayOf, timeOf } from '../../platform/format';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition, type Run } from '../../platform/queue/jobs';
import { bindingOf } from '../debtor-access/access-codes';
import { codesOfSender, withoutCodes } from '../debtor-access/code-out';
import { SettingValues } from '../settings/values';
import { keysIn } from '../vault/internal-keys';
import type { Vault } from '../vault/vault';
import { renderSms } from '../reminders/sms-reminder';
import { drawPlanCode, planCodeText } from '../payments/plan-signatures.jobs';
import { exampleData, servedTemplate, templateOfTask, TESTERS } from '../templates/template-test.jobs';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import { internationalOf, nationalOf, SmsRefused, type JsonClient, type SmsApi } from './sms-api';
import { REPORTS_AT_ONCE, replyToken, SmsPartnerClient } from './sms-partner';

/** An answer posted by SMS Partner, as the route wrote it in `sms_inbox`. */
interface IncomingSms {
  id: string;
  sender: string;
  text: string;
  date: Date;
  stop: boolean;
}

export interface SmsParts {
  vault: Vault;
  /** « Production » in Paramètres techniques › SMS (was SMSPARTNER_ENV), read again each minute: the real SMS account. Simulated otherwise, whatever the vault holds. */
  real: () => boolean;
  /** « Adresse de l’API » of Paramètres techniques › Secrets et clés (was API_PUBLIC_URL): where SMS Partner posts the answers. */
  api: () => string;
  simulated: SmsApi;
  client: JsonClient;
  /** The debtor space (`DEBTOR_PORTAL_URL`), named in the notice of a new message. */
  portal: string;
  now?: () => Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** « STOP », « Stop. », « stop sms »: the number wants no more SMS. */
export const isStop = (text: string) => /^\s*stop\b/iu.test(text);
/** The text of the code asked again (question 246): one SMS of the GSM alphabet, nothing of the case. */
export const accessCodeText = (code: string) =>
  `Legarec : votre code d'accès est ${code}. Il ouvre votre dossier sur le portail de paiement. Ne le communiquez à personne.`;
/**
 * The notice of a new message for an individual (question 256): one SMS of the GSM alphabet, the reference of the case and
 * the address of the space, nothing of the answer, no code, no personal link.
 */
export const portalNoticeText = (reference: string, portal: string) =>
  `Legarec : nouveau message dans votre espace, dossier ${reference}. Lisez-le sur ${new URL(portal).host} avec la référence du dossier et votre code d'accès.`;
/** The SMS sent in the last days are asked about until their fate is known. */
const LOOK_BACK_MS = 3 * 86_400_000;
/** What the worker files at once. */
const INBOX_AT_ONCE = 200;

/** The SMS account: simulated, or the key of the vault (TryLater without it: nothing has left). */
async function accountOf(asApplication: Run, parts: Omit<SmsParts, 'portal'>): Promise<SmsApi> {
  if (!parts.real()) return parts.simulated;
  const [row] = await asApplication((tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.sms_partner_key()`);
  const apiKey = row?.id && row.value_cipher ? parts.vault.open(row.id, row.value_cipher) : null;
  if (!apiKey) throw new TryLater('NO_KEY');
  return new SmsPartnerClient(parts.client, apiKey, `${parts.api()}/hooks/smspartner/${replyToken(apiKey)}`);
}

/** The code of the debtor and the mobile it goes to, read by the worker; null when there is none to send. */
async function codeToSend(tx: Transaction, vault: Vault, debtorId: string): Promise<{ phone: string; code: string } | null> {
  const [row] = await tx.$queryRaw<{ debtor_id: string; code_cipher: Uint8Array; phone: string }[]>`SELECT * FROM app.access_code_sms(${debtorId}::uuid)`;
  if (!row) return null;
  const [current, ...previous] = await keysIn(tx, vault, 'ACCESS_CODE_KEY');
  try {
    return { phone: row.phone, code: new Keyring(current!, previous).decrypt(row.code_cipher, bindingOf(row.debtor_id)).toString() };
  } catch {
    return null;
  }
}

/** An answer of a collaborator by SMS, and the access code a debtor asked again. One try each: they reach a person. */
export function smsJobs(parts: SmsParts): Record<string, JobDefinition> {
  return {
    'staff-sms': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ payload, asAuthor, authorize }) => {
        const exchangeId = typeof payload.exchangeId === 'string' && UUID.test(payload.exchangeId) ? payload.exchangeId : null;
        if (!exchangeId) throw new GiveUp('NO_IDENTIFIER');
        const seen = await asAuthor((tx) => tx.exchange.findUnique({ where: { id: exchangeId }, select: { caseId: true } }));
        if (!seen) throw new GiveUp('NOT_FOUND');
        // On a case, its author still acts on it; without one, the manager still is.
        const asApplication = await authorize(
          seen.caseId
            ? mayActOn(seen.caseId)
            : async (tx) => (await tx.$queryRaw<{ role: string | null }[]>`SELECT app.staff_role() AS role`)[0]?.role === 'COLLECTION_MANAGER',
        );
        const exchange = await asApplication((tx) =>
          tx.exchange.findUnique({ where: { id: exchangeId }, select: { state: true, counterpart: true, text: true } }),
        );
        if (exchange?.state !== 'QUEUED') return;
        // A STOP arrived meanwhile: nothing leaves.
        const stopped = await asApplication((tx) =>
          tx.phoneOptOut.findFirst({ where: { phone: exchange.counterpart, liftedAt: null }, select: { phone: true } }),
        );
        if (stopped) {
          await asApplication((tx) => tx.exchange.updateMany({ where: { id: exchangeId }, data: { state: 'FAILED', errorCode: 'STOPPED' } }));
          return;
        }
        const api = await accountOf(asApplication, parts);
        let providerId: string;
        try {
          providerId = await api.send(internationalOf(exchange.counterpart), exchange.text);
        } catch (error) {
          const code = error instanceof SmsRefused ? error.code : 'SMS_UNREACHABLE';
          await asApplication((tx) => tx.exchange.updateMany({ where: { id: exchangeId }, data: { state: 'FAILED', errorCode: code } }));
          throw new GiveUp(code);
        }
        await asApplication((tx) => tx.exchange.updateMany({ where: { id: exchangeId }, data: { state: 'SENT', messageId: `smspartner-out:${providerId}` } }));
      },
    },
    // Queued by the answer of a colleague in the space of an individual (SendingsService.noticeOfAnswer). Read again here:
    // a case closed, a number gone or a STOP meanwhile, and nothing leaves. The text is kept nowhere; the history says it left.
    'portal-notice-sms': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ payload, asAuthor, authorize }) => {
        const caseId = typeof payload.case === 'string' && UUID.test(payload.case) ? payload.case : null;
        if (!caseId) throw new GiveUp('NO_IDENTIFIER');
        const asApplication = await authorize(mayActOn(caseId));
        const [found] = await asApplication((tx) => tx.$queryRaw<{ phone: string; reference: string }[]>`SELECT * FROM app.portal_notice_sms(${caseId}::uuid)`);
        if (!found) return;
        // Never at night, on a Sunday nor on a public holiday: it waits for the hours of the firm.
        const settings = await asApplication((tx) => SettingValues.read(tx));
        const moment = (parts.now ?? (() => new Date()))();
        if (contactHours((field) => settings.text('firm', 'relances', field)).outsideHours('SMS', dayOf(moment), timeOf(moment)))
          throw new TryLater('OUTSIDE_HOURS');
        const api = await accountOf(asApplication, parts);
        try {
          await api.send(internationalOf(found.phone), portalNoticeText(found.reference, parts.portal));
        } catch (error) {
          throw new GiveUp(error instanceof SmsRefused ? error.code : 'SMS_UNREACHABLE');
        }
        // Neither the number nor the text. In the name of the colleague who answered while the case is theirs.
        const note = (tx: Transaction) =>
          tx.$executeRaw`SELECT app.add_case_event(${caseId}::uuid, 'REMINDER_SENT', 'Avis de nouveau message envoyé', 'SMS · avis de nouveau message', 'info'::event_tone, false) WHERE app.case_writable(${caseId}::uuid)`;
        await asAuthor(note).catch((error: unknown) => {
          // Only a refusal of the rights hands it to the application.
          if (databaseCode(error) !== '42501') throw error;
          return asApplication(note);
        });
      },
    },
    // Queued by the sign-in page (app.ask_code_by_sms), nobody signed in. The code is read and sent here, and kept nowhere:
    // no exchange, no history, no journal holds it (DECISIONS, 24/11/2026).
    'access-code-sms': {
      from: ['ANONYMOUS'],
      repeatable: false,
      run: async ({ payload, authorize }) => {
        const debtorId = typeof payload.debtor === 'string' && UUID.test(payload.debtor) ? payload.debtor : null;
        if (!debtorId) throw new GiveUp('NO_IDENTIFIER');
        const asApplication = await authorize(() => Promise.resolve(true));
        // Read again now: a case closed, a number gone or a STOP meanwhile, and nothing leaves.
        const found = await asApplication((tx) => codeToSend(tx, parts.vault, debtorId));
        if (!found) return;
        const api = await accountOf(asApplication, parts);
        try {
          await api.send(internationalOf(found.phone), accessCodeText(found.code));
        } catch (error) {
          throw new GiveUp(error instanceof SmsRefused ? error.code : 'SMS_UNREACHABLE');
        }
      },
    },
    // The code of signature of a plan, asked by its debtor (question 449): drawn when it leaves, kept only as its digest.
    // Asked, so not held by the caps on contacts nor by the hours of the firm. One try: it reaches a person.
    'plan-code-sms': {
      from: ['DEBTOR'],
      repeatable: false,
      run: async ({ payload, authorize }) => {
        const codeId = typeof payload.code === 'string' && UUID.test(payload.code) ? payload.code : null;
        if (!codeId) throw new GiveUp('NO_IDENTIFIER');
        const asApplication = await authorize(() => Promise.resolve(true));
        // The account first: without it, the code is not drawn and the task may wait.
        const api = await accountOf(asApplication, parts);
        const drawn = await drawPlanCode(asApplication, parts.vault, codeId, 'SMS');
        if (!drawn) return;
        try {
          await api.send(internationalOf(drawn.to), planCodeText(drawn.code));
        } catch (error) {
          throw new GiveUp(error instanceof SmsRefused ? error.code : 'SMS_UNREACHABLE');
        }
      },
    },
    // « M’envoyer un test » of an SMS template (11/12/2026): its version in service with the first example of the preview
    // and the values of the firm, to the personal mobile of whoever asked. Nothing of a real case; kept nowhere. One try.
    'template-test-sms': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ payload, asAuthor, authorize }) => {
        const asApplication = await authorize(async (tx) => {
          const [row] = await tx.$queryRaw<{ role: string | null }[]>`SELECT app.staff_role()::text AS role`;
          return TESTERS.includes(row?.role ?? '');
        });
        const [served, mine] = await asAuthor(
          async (tx) =>
            [
              await templateOfTask(tx, payload).then((id) => (id ? servedTemplate(tx, id) : null)),
              await tx.$queryRaw<{ mobile: string }[]>`SELECT mobile FROM app.personal_mobiles() WHERE user_id = app.user_id()`.then((rows) => rows[0]),
            ] as const,
        );
        if (served?.item.kind !== 'SMS') throw new GiveUp('NOT_AVAILABLE');
        if (!mine) throw new GiveUp('NO_MOBILE');
        const settings = await asApplication((tx) => SettingValues.read(tx));
        const values: Record<string, string> = {};
        for (const [group, fields] of Object.entries(exampleData(0, (field: string) => settings.text('firm', 'cabinet', field))))
          for (const [field, value] of Object.entries(fields)) values[`${group}.${field}`] = String(value);
        const text = renderSms(served.source, values);
        if (!text) throw new GiveUp('NOT_AVAILABLE');
        // A value of the firm, or a text of the template, still between brackets: nothing leaves with it.
        if (PLACEHOLDER.test(text)) throw new GiveUp('FIRM_INCOMPLETE');
        const api = await accountOf(asApplication, parts);
        try {
          await api.send(mine.mobile, `Test : ${text}`);
        } catch (error) {
          throw new GiveUp(error instanceof SmsRefused ? error.code : 'SMS_UNREACHABLE');
        }
      },
    },
  };
}

/**
 * Every minute, the answers SMS Partner posted (`sms_inbox`): each one filed once in the conversation of its number, then
 * taken out of the inbox. Answers the number filed.
 */
export async function readSms(asWorker: Run, parts: { logger: AppLogger; vault: Vault }): Promise<number> {
  try {
    const rows = await asWorker((tx) =>
      tx.smsInbox.findMany({
        orderBy: { receivedAt: 'asc' },
        take: INBOX_AT_ONCE,
        select: { id: true, sender: true, body: true, stop: true, receivedAt: true },
      }),
    );
    let read = 0;
    for (const row of rows) {
      const sms = { id: row.id, sender: row.sender, text: row.body, date: row.receivedAt, stop: row.stop };
      const filed = await asWorker(async (tx) => {
        const done = await record(tx, parts.vault, sms);
        await tx.smsInbox.deleteMany({ where: { id: row.id } });
        return done;
      });
      if (filed) read += 1;
    }
    return read;
  } catch {
    parts.logger.warn({ errorType: 'SMS_FAILED' }, 'sms not read');
    return 0;
  }
}

/**
 * With the reading, what became of the SMS of the team sent in the last 3 days: delivered, or not delivered (`FAILED`,
 * `UNDELIVERED`). SMS Partner is asked, in one call, for those still on their way. Answers the number of SMS whose fate is
 * now known.
 */
export async function readSmsReports(asWorker: Run, parts: Omit<SmsParts, 'portal'> & { logger: AppLogger }): Promise<number> {
  try {
    const waiting = await asWorker((tx) =>
      tx.exchange.findMany({
        where: {
          channel: 'SMS',
          direction: 'OUT',
          state: 'SENT',
          deliveredAt: null,
          occurredAt: { gte: new Date(Date.now() - LOOK_BACK_MS) },
          messageId: { startsWith: 'smspartner-out:' },
        },
        orderBy: { occurredAt: 'asc' },
        take: REPORTS_AT_ONCE,
        select: { id: true, messageId: true, counterpart: true },
      }),
    );
    if (!waiting.length) return 0;
    const api = await accountOf(asWorker, parts);
    const asked = waiting.map((item) => ({ exchange: item.id, id: item.messageId!.slice('smspartner-out:'.length), to: internationalOf(item.counterpart) }));
    const reports = await api.reports(asked);
    let known = 0;
    for (const item of asked) {
      const report = reports.get(item.id);
      if (!report || report.state === 'PENDING') continue;
      const data = report.state === 'DELIVERED' ? { deliveredAt: report.at } : { state: 'FAILED' as const, errorCode: 'UNDELIVERED' };
      const { count } = await asWorker((tx) => tx.exchange.updateMany({ where: { id: item.exchange, state: 'SENT', deliveredAt: null }, data }));
      known += count;
    }
    return known;
  } catch (error) {
    parts.logger.warn({ errorType: error instanceof SmsRefused ? error.code : error instanceof TryLater ? 'NO_KEY' : 'SMS_FAILED' }, 'sms reports not read');
    return 0;
  }
}

async function record(tx: Transaction, vault: Vault, sms: IncomingSms): Promise<boolean> {
  const phone = nationalOf(sms.sender);
  if (!phone) return false;
  const messageId = `smspartner-in:${sms.id}`;
  if (await tx.exchange.findFirst({ where: { channel: 'SMS', messageId }, select: { id: true } })) return false;
  let conversation = await tx.conversation.findFirst({
    where: { kind: 'SMS', counterpart: phone },
    orderBy: { lastMessageAt: 'desc' },
    select: { id: true, caseId: true, creditorId: true },
  });
  if (!conversation) {
    // The case whose phone this is, when only one open case knows it; otherwise the manager links it.
    const cases = await tx.$queryRaw<{ case_id: string; creditor_id: string }[]>`
      SELECT DISTINCT k.case_id, k.creditor_id FROM case_contacts k JOIN cases c ON c.id = k.case_id
      WHERE k.kind = 'PHONE' AND k.invalidated_at IS NULL AND k.value_normalized = ${phone} AND c.closed_on IS NULL AND c.anonymized_at IS NULL
      LIMIT 2`;
    const only = cases.length === 1 ? cases[0]! : null;
    conversation = await tx.conversation.create({
      data: {
        kind: 'SMS',
        caseId: only?.case_id ?? null,
        creditorId: only?.creditor_id ?? null,
        counterpart: phone,
        counterpartName: '',
        lastMessageAt: sms.date,
      },
      select: { id: true, caseId: true, creditorId: true },
    });
  }
  // The access code of whoever may have written never reaches the table, the screens nor the AI (security review).
  const codes = await codesOfSender(tx, vault, { caseId: conversation.caseId, kind: 'PHONE', value: phone });
  await tx.exchange.create({
    data: {
      conversationId: conversation.id,
      caseId: conversation.caseId,
      creditorId: conversation.creditorId,
      channel: 'SMS',
      direction: 'IN',
      state: 'RECEIVED',
      counterpart: phone,
      text: withoutCodes(sms.text, codes),
      messageId,
      occurredAt: sms.date,
    },
    select: { id: true },
  });
  await tx.conversation.updateMany({ where: { id: conversation.id }, data: { unread: true, lastMessageAt: sms.date } });
  if (sms.stop || isStop(sms.text)) {
    const known = await tx.phoneOptOut.findFirst({ where: { phone }, select: { phone: true } });
    if (known) await tx.phoneOptOut.updateMany({ where: { phone }, data: { stoppedAt: sms.date, liftedAt: null, liftedBy: null } });
    else await tx.phoneOptOut.create({ data: { phone, stoppedAt: sms.date }, select: { phone: true } });
  }
  return true;
}
