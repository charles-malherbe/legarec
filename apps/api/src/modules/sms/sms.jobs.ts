import type { Transaction } from '../../platform/database/database';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition, type Run } from '../../platform/queue/jobs';
import { OvhRefused, type JsonClient } from '../mailboxes/ovh';
import type { Vault } from '../vault/vault';
import { internationalOf, nationalOf, OvhSmsClient, type IncomingSms, type SmsApi } from './ovh-sms';

export interface SmsParts {
  vault: Vault;
  /** `OVH_ENV=production`, said in so many words: the real SMS account. Simulated otherwise, whatever the vault holds. */
  real: boolean;
  simulated: SmsApi;
  client: JsonClient;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** « STOP », « Stop. », « stop sms »: the number wants no more SMS. */
export const isStop = (text: string) => /^\s*stop\b/iu.test(text);
/** What arrived in the last days is asked again each time: each SMS is still written once. */
const LOOK_BACK_MS = 3 * 86_400_000;

/** The SMS account: simulated, or the keys of the vault (TryLater without them: nothing has left). */
async function accountOf(asApplication: Run, parts: SmsParts): Promise<SmsApi> {
  if (!parts.real) return parts.simulated;
  const rows = await asApplication((tx) => tx.$queryRaw<{ name: string; id: string; value_cipher: Uint8Array }[]>`SELECT * FROM app.ovh_sms_keys()`);
  const value = (name: string) => {
    const row = rows.find((item) => item.name === name);
    return row ? parts.vault.open(row.id, row.value_cipher) : null;
  };
  const [appKey, appSecret, consumerKey, service] = ['OVH_SMS_APP_KEY', 'OVH_SMS_APP_SECRET', 'OVH_SMS_CONSUMER_KEY', 'OVH_SMS_SERVICE_NAME'].map(value);
  if (!appKey || !appSecret || !consumerKey || !service) throw new TryLater('NO_KEY');
  return new OvhSmsClient(parts.client, { appKey, appSecret, consumerKey }, service);
}

/** An answer of a collaborator by SMS. One try: it reaches a person. */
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
          const code = error instanceof OvhRefused ? error.code : 'OVH_UNREACHABLE';
          await asApplication((tx) => tx.exchange.updateMany({ where: { id: exchangeId }, data: { state: 'FAILED', errorCode: code } }));
          throw new GiveUp(code);
        }
        await asApplication((tx) => tx.exchange.updateMany({ where: { id: exchangeId }, data: { state: 'SENT', messageId: `ovh-sms-out:${providerId}` } }));
      },
    },
  };
}

/** Every few minutes, what arrived on the SMS account: each SMS once, in the conversation of its number. */
export async function readSms(asWorker: Run, parts: SmsParts & { logger: AppLogger }): Promise<number> {
  try {
    const api = await accountOf(asWorker, parts);
    const received = await api.incoming(new Date(Date.now() - LOOK_BACK_MS));
    let read = 0;
    for (const sms of received) if (await asWorker((tx) => record(tx, sms))) read += 1;
    return read;
  } catch (error) {
    parts.logger.warn({ errorType: error instanceof OvhRefused ? error.code : error instanceof TryLater ? 'NO_KEY' : 'SMS_FAILED' }, 'sms not read');
    return 0;
  }
}

async function record(tx: Transaction, sms: IncomingSms): Promise<boolean> {
  const phone = nationalOf(sms.sender);
  if (!phone) return false;
  const messageId = `ovh-sms-in:${sms.id}`;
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
  await tx.exchange.create({
    data: {
      conversationId: conversation.id,
      caseId: conversation.caseId,
      creditorId: conversation.creditorId,
      channel: 'SMS',
      direction: 'IN',
      state: 'RECEIVED',
      counterpart: phone,
      text: sms.text,
      messageId,
      occurredAt: sms.date,
    },
    select: { id: true },
  });
  await tx.conversation.updateMany({ where: { id: conversation.id }, data: { unread: true, lastMessageAt: sms.date } });
  if (isStop(sms.text)) {
    const known = await tx.phoneOptOut.findFirst({ where: { phone }, select: { phone: true } });
    if (known) await tx.phoneOptOut.updateMany({ where: { phone }, data: { stoppedAt: sms.date, liftedAt: null, liftedBy: null } });
    else await tx.phoneOptOut.create({ data: { phone, stoppedAt: sms.date }, select: { phone: true } });
  }
  return true;
}
