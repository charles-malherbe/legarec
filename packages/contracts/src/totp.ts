/** The codes of an « application d’authentification » (RFC 6238), for the sites kept in « Coffre » (30/12/2026). */
export const TOTP_ALGORITHMS = ['SHA1', 'SHA256', 'SHA512'] as const;
export type TotpKey = { key: string; digits: number; period: number; algorithm: (typeof TOTP_ALGORITHMS)[number] };
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const USUAL = { digits: 6, period: 30, algorithm: 'SHA1' } as const;

/** What a site gives to set up its second factor: a key, in groups or not, or the `otpauth://` address behind its QR code. */
export function readTotp(typed: string): TotpKey | null {
  let read: Omit<TotpKey, 'algorithm'> & { algorithm: string } = { ...USUAL, key: typed };
  if (/^\s*otpauth:/iu.test(typed)) {
    const address = /^\s*otpauth:\/\/totp\/?[^?]*\?(.+)$/iu.exec(typed.trim());
    if (!address) return null;
    const said = new URLSearchParams(address[1]);
    read = {
      key: said.get('secret') ?? '',
      digits: Number(said.get('digits') ?? USUAL.digits),
      period: Number(said.get('period') ?? USUAL.period),
      algorithm: (said.get('algorithm') ?? USUAL.algorithm).toUpperCase().replace('-', ''),
    };
  }
  const key = read.key.replace(/[\s-]/gu, '').replace(/=+$/u, '').toUpperCase();
  const algorithm = TOTP_ALGORITHMS.find((one) => one === read.algorithm);
  // Sixteen characters are the shortest key the sites give.
  if (!/^[A-Z2-7]{16,256}$/u.test(key) || !algorithm) return null;
  if (![6, 7, 8].includes(read.digits) || !Number.isInteger(read.period) || read.period < 15 || read.period > 120) return null;
  return { key, digits: read.digits, period: read.period, algorithm };
}

/** The same key as it is kept: alone, or in its address when it does not follow the usual rules. Neither the site nor the account. */
export function totpText({ key, digits, period, algorithm }: TotpKey): string {
  if (digits === USUAL.digits && period === USUAL.period && algorithm === USUAL.algorithm) return key;
  return `otpauth://totp/?secret=${key}&digits=${digits}&period=${period}&algorithm=${algorithm}`;
}

function bytesOf(key: string) {
  const bytes = new Uint8Array(Math.floor((key.length * 5) / 8));
  let held = 0;
  let bits = 0;
  let at = 0;
  for (const letter of key) {
    held = ((held << 5) | ALPHABET.indexOf(letter)) & 0xfff;
    bits += 5;
    if (bits < 8) continue;
    bits -= 8;
    bytes[at++] = (held >> bits) & 0xff;
  }
  return bytes;
}

/** Seconds during which the code of this moment is still good. */
export const totpLeft = ({ period }: Pick<TotpKey, 'period'>, now = Date.now()) => period - (Math.floor(now / 1000) % period);

/** « 123 456 », as the telephones show it. */
export const totpGrouped = (code: string) => (code.length === 7 ? code : `${code.slice(0, code.length / 2)} ${code.slice(code.length / 2)}`);

/** HMAC over a plain digest: a phone has the second and not the first. */
async function signed(algorithm: TotpKey['algorithm'], key: Uint8Array, message: Uint8Array) {
  const digest = async (...parts: Uint8Array[]) => {
    const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }
    return new Uint8Array(await crypto.subtle.digest(`SHA-${algorithm.slice(3)}`, all));
  };
  const block = new Uint8Array(algorithm === 'SHA512' ? 128 : 64);
  block.set(key.length > block.length ? await digest(key) : key);
  const inner = await digest(
    block.map((byte) => byte ^ 0x36),
    message,
  );
  return digest(
    block.map((byte) => byte ^ 0x5c),
    inner,
  );
}

/** The code of this moment, worked out where it is shown: the key goes nowhere else. */
export async function totpCode({ key, digits, period, algorithm }: TotpKey, now = Date.now()): Promise<string> {
  const step = Math.floor(now / 1000 / period);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setUint32(0, Math.floor(step / 2 ** 32));
  counter.setUint32(4, step % 2 ** 32);
  const hash = await signed(algorithm, bytesOf(key), new Uint8Array(counter.buffer));
  const number = new DataView(hash.buffer).getUint32(hash.at(-1)! & 0xf) & 0x7fffffff;
  return String(number % 10 ** digits).padStart(digits, '0');
}
