import { firebaseAccountOf, type FirebaseAccount } from '@legarec/contracts';
import type { AppLogger } from '../../platform/logging/logger';
import type { Run } from '../../platform/queue/jobs';
import type { PushGateway, PushSender } from '../../push/fcm';
import type { Vault } from '../vault/vault';

/** Where the address of a phone is kept: its encryption is bound to it. */
export const PHONE = { table: 'user_sessions', column: 'push_token_cipher' } as const;

/** What a phone shows, even locked: what happened, never who, which case nor how much. */
export const SENTENCES: Record<string, string> = {
  SUPPORT_ACTION: 'Un compte de l’équipe a été dépanné.',
  SUPPORT_TICKET: 'Une demande d’assistance vous attend.',
  PASSWORD_RESET: 'Un mot de passe a été réinitialisé.',
  DELEGATION_ENDED: 'Une délégation a pris fin.',
  DEVELOPER_CHANGED: 'Un compte Développeur a changé.',
  CASE_ASSIGNED: 'Des dossiers vous ont été confiés.',
  SUBSTITUTE_NOTICE: 'Du nouveau sur un dossier que vous suivez en remplacement.',
  PLAN_DECIDED: 'Une décision a été prise sur un échéancier.',
  DEBTOR_BLOCKED: 'L’accès d’un débiteur est bloqué.',
  AI_BUDGET: 'Le budget de l’assistant IA est bientôt atteint.',
  DEBTOR_ACCESS_ALERT: 'Alerte de sécurité sur le portail de paiement.',
  SENDING_FAILED: 'Un envoi n’est pas parti.',
  FILES_SWEEP: 'Le contrôle des fichiers demande votre attention.',
  ANTIVIRUS_DOWN: 'L’antivirus ne répond plus.',
  RESEND_HOOK_REFUSED: 'Le suivi des e-mails demande votre attention.',
  RESEND_HOOK_BUSY: 'Le suivi des e-mails demande votre attention.',
  ACCOUNT_EMAIL_FAILED: 'Un e-mail de compte n’est pas parti.',
  CONTACT_EMAIL_FAILED: 'Un message du site vitrine n’est pas parti.',
  EMAIL_BOUNCED: 'Une adresse e-mail ne fonctionne plus.',
  EMAIL_COMPLAINED: 'Un destinataire a signalé un e-mail.',
  DEBTOR_INSOLVENT: 'Une procédure collective concerne un dossier.',
  CREDITOR_ANSWERED: 'Un créancier a répondu à une demande.',
  PLAN_SIGNED: 'Un échéancier a été signé.',
  EMAIL_CHECK_INVALID: 'Une adresse e-mail ne fonctionne plus.',
  EMAIL_CHECKS_EXHAUSTED: 'La vérification des adresses e-mail est arrêtée.',
  TEMPLATES_ARCHIVED: 'Des modèles ont été archivés.',
  BANK_CONSENT_ENDING: 'L’accord donné à la banque prend bientôt fin.',
  PLAN_EXPIRED: 'Un échéancier n’a pas été signé à temps.',
  BANK_FEED_FAILED: 'La lecture de la banque a échoué.',
};
/** One message for a minute, however much happened in it. */
export function pushSentence(kinds: readonly string[]): string {
  const [only] = kinds;
  if (kinds.length > 1) return `${kinds.length} nouvelles notifications.`;
  return SENTENCES[only ?? ''] ?? 'Une nouvelle notification.';
}

export interface PushParts {
  asWorker: Run;
  vault: Vault;
  gateway: PushGateway;
  /** Production: outside it nothing leaves, whatever the vault holds. */
  real: boolean;
  logger: AppLogger;
}
const AT_ONCE = 10;

/**
 * Each minute (24/12/2026): what is new goes to the phones of whoever it is for. One try: a message that failed is not lost,
 * the page Notifications holds it. Without the key of Firebase nothing is taken.
 */
export async function pushNotices({ asWorker, vault, gateway, real, logger }: PushParts): Promise<number> {
  if (!real) return 0;
  const [key] = await asWorker((tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.fcm_key()`);
  if (!key?.id || !key.value_cipher) return 0;
  let send: PushSender;
  try {
    const account: FirebaseAccount | null = firebaseAccountOf(vault.open(key.id, key.value_cipher));
    if (!account) throw new Error('KEY_MALFORMED');
    send = await gateway.open(account);
  } catch (error) {
    // A code of ours, or the kind of the failure: never what Google said, nor anything of the key.
    const errorType = error instanceof Error && /^[A-Z_]+$/u.test(error.message) ? error.message : 'PROVIDER_FAILED';
    logger.warn({ kind: 'push', errorType }, 'phones not reachable');
    return 0;
  }
  const phones = await asWorker((tx) => tx.$queryRaw<{ session_id: string; token_cipher: Uint8Array; kinds: string[] }[]>`SELECT * FROM app.take_pushes()`);
  let sent = 0;
  let failed = 0;
  const tell = async ({ session_id: id, token_cipher: cipher, kinds }: (typeof phones)[number]) => {
    const outcome = await send(vault.openFor({ ...PHONE, id }, cipher), pushSentence(kinds));
    if (outcome === 'GONE') await asWorker((tx) => tx.$executeRaw`SELECT app.forget_push_device(${id}::uuid)`);
    if (outcome === 'SENT') sent += 1;
    if (outcome === 'FAILED') failed += 1;
  };
  for (let from = 0; from < phones.length; from += AT_ONCE)
    for (const { status } of await Promise.allSettled(phones.slice(from, from + AT_ONCE).map(tell))) if (status === 'rejected') failed += 1;
  if (failed) logger.warn({ kind: 'push', count: failed }, 'phones not told');
  return sent;
}
