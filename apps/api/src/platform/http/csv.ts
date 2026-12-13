import { CSV_TYPE, exportOf, type Block, type ExportFormat, type ExportList } from '@legarec/contracts';
import { StreamableFile } from '@nestjs/common';

/** A CSV built by `packages/contracts` (`toCsv`), under a neutral name: never a name, a number or a code. */
export function csvFile(text: string, name: string): StreamableFile {
  const bytes = Buffer.from(text, 'utf8');
  return new StreamableFile(bytes, { type: CSV_TYPE, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
}

/** The export of a list in the format asked, Excel by default (13/12/2026), under a neutral name with the day alone. */
export function exportFile(blocks: Block[], list: ExportList, day: string, format: ExportFormat): StreamableFile {
  const { bytes, type, name } = exportOf(blocks, list, day, format);
  return new StreamableFile(Buffer.from(bytes), { type, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
}
