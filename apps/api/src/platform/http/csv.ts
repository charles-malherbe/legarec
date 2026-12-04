import { CSV_TYPE } from '@legarec/contracts';
import { StreamableFile } from '@nestjs/common';

/** A CSV built by `packages/contracts` (`toCsv`), under a neutral name: never a name, a number or a code. */
export function csvFile(text: string, name: string): StreamableFile {
  const bytes = Buffer.from(text, 'utf8');
  return new StreamableFile(bytes, { type: CSV_TYPE, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
}
