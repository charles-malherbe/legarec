import QRCode from 'qrcode';

/**
 * A QR code drawn in SVG for a page: error correction M, as the EPC asks, and a margin of two modules around it. Drawn
 * inside the page: no namespace to name, nothing that reads like an address outside it.
 */
export async function qrCodeSvg(text: string): Promise<string> {
  const svg = await QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
  return svg.replace(' xmlns="http://www.w3.org/2000/svg"', '').trim();
}
