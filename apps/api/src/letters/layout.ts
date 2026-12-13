import Handlebars from 'handlebars';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Transaction } from '../platform/database/database';
import { TryLater } from '../platform/queue/errors';
import type { Run } from '../platform/queue/jobs';
import { charteAssets, charteEngine } from '../platform/pdf/charte';
import type { Storage } from '../platform/storage/storage';

const IMAGE_TYPES: Record<string, string> = { PNG: 'image/png', JPEG: 'image/jpeg' };

/**
 * The image of the signature of the « Directeur signataire » (questions 308 and 378), as a data URL the page carries
 * (Chromium fetches nothing): the latest one found clean and not withdrawn; '' without one, and the letter is signed as
 * before. Read with the rights of the application. A file that cannot be read makes the letter wait, never leave unsigned.
 */
export async function signatureImage(asApplication: Run, storage: Pick<Storage, 'serverOnly'>): Promise<string> {
  const found = await asApplication(async (tx: Transaction) => {
    const [signer] = await tx.$queryRaw<{ signature_id: string | null }[]>`SELECT signature_id FROM app.firm_signer()`;
    if (!signer?.signature_id) return null;
    return tx.directorSignature.findFirst({
      where: { id: signer.signature_id, scanStatus: 'CLEAN', withdrawnAt: null },
      select: { storageKey: true, kind: true },
    });
  });
  const type = found ? IMAGE_TYPES[found.kind] : undefined;
  if (!found || !type) return '';
  try {
    // On the disk of the server alone, where the API keeps it (12/12/2026): never asked of the bucket.
    return `data:${type};base64,${(await storage.serverOnly().read(found.storageKey)).toString('base64')}`;
  } catch {
    throw new TryLater('STORAGE_UNAVAILABLE');
  }
}

const block = (templates: string, name: string) => readFileSync(join(templates, 'letter', `${name}.hbs`), 'utf8');

/** The blocks of a letter an e-mail of the catalogue quotes too (`en_tete`, `mentions_recouvrement`), without the signature. */
export function letterBlocks(templates: string, engine: typeof Handlebars = Handlebars.create()): typeof Handlebars {
  engine.registerPartial('en_tete', block(templates, 'en_tete'));
  engine.registerPartial('mentions_recouvrement', block(templates, 'mentions_recouvrement'));
  return engine;
}

/** What the page of a letter reads besides the blocks: its body, its subject and the reference of its case. */
export interface LetterPage {
  content: string;
  lettre: { objet: string };
  dossier: { reference: string };
}

/**
 * The page of a letter (`letter.hbs`) and its blocks, laid out as the cabinet's models of documents (06/12/2026): the
 * charte, the logo of the kit, and in a letter the block of the mentions opened by the signature (`signature.hbs`).
 * `engine` fills the template of Paramètres › Modèles; `page` puts its body in the page.
 */
export function letterLayout(templates: string) {
  const engine = letterBlocks(templates, charteEngine(templates));
  // The image of the signature, given by the API only (`signatureImage`): a data URL of a PNG or a JPEG, or nothing.
  engine.registerHelper('signatureImage', (data: unknown) => {
    const image = (data as { signature?: { image?: unknown } } | undefined)?.signature?.image;
    return typeof image === 'string' && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/u.test(image) ? image : '';
  });
  engine.registerPartial('mentions_recouvrement', `${block(templates, 'signature')}${block(templates, 'mentions_recouvrement')}`);
  const layout = engine.compile(readFileSync(join(templates, 'letter.hbs'), 'utf8'), { strict: true });
  const brand = charteAssets(templates);
  return {
    engine,
    // The reference is written in the style of the page (« Réf. … (suite) »): letters, digits and dashes only.
    page: ({ content, lettre, dossier }: LetterPage) => layout({ content, lettre, dossier: { reference: dossier.reference.replace(/[^\w-]/gu, '') }, brand }),
  };
}
