import { ProviderRefused } from '../../emails/resend';
import type { MySendingBoxClient } from '../../letters/mysendingbox';
import type { Run } from '../../platform/queue/jobs';
import { SettingValues } from '../settings/values';
import type { Vault } from '../vault/vault';

/** The shortest letter that leaves: one page, after the page of the address (`insert_blank_page`). */
const PAGES = 2;
/** Read again once a day: the price follows the volume of the month before. */
const FRESH_MS = 20 * 3_600_000;
const POSTAGES = [
  ['REGISTERED_LETTER', 'lrar'],
  ['LETTER', 'prioritaire'],
] as const;

interface Parts {
  vault: Vault;
  mysendingbox: Pick<MySendingBoxClient, 'price'>;
  /** « Production » in Paramètres techniques › Courriers, in production. */
  real: () => boolean;
  now?: () => Date;
}

/**
 * The price of a letter by each way of sending, for « Rédaction » (29/12/2026), asked of MySendingBox outside any
 * transaction with the key the letters leave with. Without a key, nothing is asked and nothing is shown. A price that
 * cannot be read keeps the last one known, with its day. True when one was written.
 */
export async function readLetterPrices(asWorker: Run, { vault, mysendingbox, real, now = () => new Date() }: Parts): Promise<boolean> {
  const at = now();
  const key = await asWorker(async (tx) => {
    if ((await tx.letterPrice.count({ where: { readAt: { gt: new Date(at.getTime() - FRESH_MS) } } })) === POSTAGES.length) return null;
    const settings = await SettingValues.read(tx);
    const live = real() && settings.text('firm', 'cabinet', 'letters') === 'Production';
    const name = live ? 'MYSENDINGBOX_API_KEY' : 'MYSENDINGBOX_TEST_API_KEY';
    const [stored] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key(${name})`;
    const opened = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
    return opened && !live && !opened.startsWith('test_') ? null : opened;
  });
  if (!key) return false;
  let written = false;
  for (const [channel, postage] of POSTAGES) {
    let priceCents: number | null;
    try {
      priceCents = await mysendingbox.price(key, postage, PAGES);
    } catch (error) {
      // A key refused answers the same for the other one.
      if (error instanceof ProviderRefused) return written;
      continue;
    }
    if (priceCents === null) continue;
    const row = { priceCents, readAt: at };
    await asWorker((tx) => tx.letterPrice.upsert({ where: { channel }, create: { channel, ...row }, update: row, select: { channel: true } }));
    written = true;
  }
  return written;
}
