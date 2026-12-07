import { isPlaceholder, isValidIban } from './firm';

/** What a transfer QR code carries at most (EPC069-12). */
const EPC_MAX_BYTES = 331;
const BIC = /^[A-Z]{4}[A-Z]{2}[A-Z\d]{2}(?:[A-Z\d]{3})?$/u;
const compact = (value: string) => value.replace(/\s/gu, '').toUpperCase();

export interface TransferQr {
  /** The holder of the dedicated account (Paramètres du cabinet › Cabinet). */
  holder: string;
  iban: string;
  bic: string;
  /** What is still owed, in cents. */
  cents: number;
  /** The reference of the case, the label of the transfer: never the access code. */
  reference: string | null;
}

/**
 * The text of the transfer QR code a banking app reads (EPC069-12 « BCD », version 002, UTF-8, SEPA credit transfer): the
 * holder, the IBAN and the BIC of the dedicated account, the amount still owed, and the reference of the case as the
 * label (07/12/2026). Null when a value is still between brackets or missing, when one is not valid, when nothing is owed,
 * or when the text would not fit: then no QR code is shown, and the details stay written as before.
 */
export function transferQrText({ holder, iban, bic, cents, reference }: TransferQr): string | null {
  const label = (reference ?? '').trim();
  if ([holder, iban, bic, label].some((value) => !value.trim() || isPlaceholder(value))) return null;
  const name = holder.replace(/\s+/gu, ' ').trim();
  const account = compact(iban);
  const bank = compact(bic);
  if (name.length > 70 || !isValidIban(account) || !BIC.test(bank) || label.length > 140 || /\s{2}|[\n\r]/u.test(label)) return null;
  if (!Number.isInteger(cents) || cents < 1 || cents > 99_999_999_999) return null;
  const amount = `EUR${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
  // Purpose and structured reference left empty: the label is free text.
  const text = ['BCD', '002', '1', 'SCT', bank, name, account, amount, '', '', label].join('\n');
  return new TextEncoder().encode(text).byteLength <= EPC_MAX_BYTES ? text : null;
}
