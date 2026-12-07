import { transferQrText, type TransferQr } from '@legarec/contracts';
import QRCode from 'qrcode';

/**
 * A QR code drawn in SVG for a page: error correction M, as the EPC asks, and a margin of two modules around it. Drawn
 * inside the page: no namespace to name, nothing that reads like an address outside it.
 */
export async function qrCodeSvg(text: string): Promise<string> {
  const svg = await QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
  return svg.replace(' xmlns="http://www.w3.org/2000/svg"', '').trim();
}

/**
 * The transfer QR code of a letter (07/12/2026), drawn in the payment box of the block `mentions_recouvrement`; '' when
 * none may be printed (`transferQrText`: a value between brackets or missing, nothing owed).
 */
export async function transferQrSvg(details: TransferQr): Promise<string> {
  const text = transferQrText(details);
  return text ? qrCodeSvg(text) : '';
}
