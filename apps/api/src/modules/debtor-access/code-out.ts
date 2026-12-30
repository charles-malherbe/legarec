import { Keyring } from '../../platform/crypto/keyring';
import type { Transaction } from '../../platform/database/database';
import { keysIn } from '../vault/internal-keys';
import type { Vault } from '../vault/vault';
import { bindingOf } from './access-codes';

/** More debtors than one address or one number ever designates: beyond, the others are left to the net below. */
const MOST = 20;
const MASK = '••••';

/**
 * The code of a debtor taken out of a text, however it was written: in any case, its letters apart or joined by spaces,
 * dots or dashes. A word that only contains it (« ABCDE ») stays.
 */
export function withoutCode(text: string, code: string | null): string {
  if (!code || !/^[A-Z]{4}$/u.test(code)) return text;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${[...code].join('[\\s.\\-_·]*')}(?![\\p{L}\\p{N}])`, 'giu');
  return text.replace(pattern, MASK);
}
/**
 * Whatever follows the word « code » closely and looks like one (four capitals of the alphabet of the codes, alone): the
 * net for a message whose sender names no known debtor. A word of four capitals after « code » is masked with it.
 */
const NEAR_CODE = /((?:\b[Cc]ode|\bCODE)\b[^\n]{0,40}?)(?<![\p{L}\p{N}])[A-HJ-NP-Z](?:[\s.\-_·]?[A-HJ-NP-Z]){3}(?![\p{L}\p{N}])/gu;

/** The codes of a text taken out: those given, then whatever looks like one after the word « code ». */
export function withoutCodes(text: string, codes: readonly string[]): string {
  let clean = text;
  for (const code of codes) clean = withoutCode(clean, code);
  // Applied again until nothing changes: « code ABCD ou EFGH ».
  for (let pass = 0; pass < 4; pass += 1) {
    const next = clean.replace(NEAR_CODE, `$1${MASK}`);
    if (next === clean) break;
    clean = next;
  }
  return clean;
}

/**
 * The codes of the debtors a received message may come from, read by the worker and kept nowhere: the debtor of its case,
 * and every debtor whose contact (current or former, of any case) is the address or the number it comes from.
 */
export async function codesOfSender(tx: Transaction, vault: Vault, from: { caseId: string | null; kind: 'EMAIL' | 'PHONE'; value: string }): Promise<string[]> {
  const rows = await tx.$queryRaw<{ debtor_id: string; code_cipher: Uint8Array }[]>`
    SELECT DISTINCT a.debtor_id, a.code_cipher FROM debtor_access_codes a JOIN cases c ON c.debtor_id = a.debtor_id
    WHERE c.id = ${from.caseId}::uuid
      OR c.id IN (SELECT k.case_id FROM case_contacts k WHERE k.kind = ${from.kind}::contact_kind AND k.value_normalized = ${from.value})
    LIMIT ${MOST}`;
  if (!rows.length) return [];
  const [current, ...previous] = await keysIn(tx, vault, 'ACCESS_CODE_KEY');
  const ring = new Keyring(current!, previous);
  return rows.flatMap((row) => {
    try {
      return [ring.decrypt(row.code_cipher, bindingOf(row.debtor_id)).toString()];
    } catch {
      return [];
    }
  });
}

/**
 * An SMS conversation linked to a case by hand (`app.link_sms`, 07/12/2026): its received messages read again without the
 * codes of the debtors it may now come from (the debtor of that case, and those whose contact is the number). Run by the
 * worker, which alone opens the codes; answers how many messages changed.
 */
export async function maskLinkedSms(tx: Transaction, vault: Vault, conversationId: string): Promise<number> {
  const conversation = await tx.conversation.findFirst({
    where: { id: conversationId, kind: 'SMS', caseId: { not: null } },
    select: { caseId: true, counterpart: true },
  });
  if (!conversation) return 0;
  const received = await tx.exchange.findMany({ where: { conversationId, direction: 'IN' }, select: { id: true, text: true } });
  if (!received.length) return 0;
  const codes = await codesOfSender(tx, vault, { caseId: conversation.caseId, kind: 'PHONE', value: conversation.counterpart });
  let changed = 0;
  for (const message of received) {
    const clean = withoutCodes(message.text, codes);
    if (clean === message.text) continue;
    const [row] = await tx.$queryRaw<{ done: boolean }[]>`SELECT app.mask_received_text(${message.id}::uuid, ${clean}) AS done`;
    if (row?.done) changed += 1;
  }
  return changed;
}

/** The same for an e-mail (`app.link_email`, 30/12/2026): its subject and the name of its attachment too. */
export async function maskLinkedEmail(tx: Transaction, vault: Vault, conversationId: string): Promise<number> {
  const conversation = await tx.conversation.findFirst({
    where: { id: conversationId, kind: 'EMAIL', caseId: { not: null } },
    select: { caseId: true, counterpart: true, subject: true },
  });
  if (!conversation) return 0;
  const received = await tx.exchange.findMany({
    where: { conversationId, direction: 'IN' },
    select: { id: true, subject: true, text: true, attachmentName: true },
  });
  if (!received.length) return 0;
  const codes = await codesOfSender(tx, vault, { caseId: conversation.caseId, kind: 'EMAIL', value: conversation.counterpart.toLowerCase() });
  const thread = withoutCodes(conversation.subject, codes);
  let changed = 0;
  for (const message of received) {
    const subject = withoutCodes(message.subject, codes);
    const text = withoutCodes(message.text, codes);
    const name = message.attachmentName === null ? null : withoutCodes(message.attachmentName, codes);
    if (subject === message.subject && text === message.text && name === message.attachmentName && thread === conversation.subject) continue;
    const [row] = await tx.$queryRaw<{ done: boolean }[]>`
      SELECT app.mask_received_email(${message.id}::uuid, ${subject}, ${text}, ${name}::text, ${thread}) AS done`;
    if (row?.done) changed += 1;
  }
  return changed;
}
