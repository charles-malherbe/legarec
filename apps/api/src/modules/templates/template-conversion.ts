import type { CustomTemplateKind } from '@legarec/contracts';
import { customTemplate, storedSource } from '@legarec/contracts/templateCatalogue';
import type { Run } from '../../platform/queue/jobs';
import { catalogueItem, convertLegacy } from './zones';

/** The job the database lets convert the versions of before (`app.template_converter`). */
export const TEMPLATE_CONVERSION_JOB = 'template-conversion';

interface LegacyRow {
  id: string;
  template_code: string;
  source: string;
  state: string;
  custom_kind: string | null;
  custom_name: string | null;
}

/**
 * The end of Handlebars for Paramètres › Modèles (15/12/2026), run by the worker until nothing is left, then a few
 * milliseconds each time: every version of before (the transactional e-mails aside, lot 4b) becomes text when it holds no
 * condition nor loop, its state kept (`TEMPLATE_CONVERTED`); otherwise it is archived, or cancelled while it waited, and the
 * template is back to its catalogue (`TEMPLATE_LEGACY_ARCHIVED`); the Directors are told once which ones. One worker at a
 * time: the others find the lock taken and leave.
 */
export async function convertLegacyTemplates(asWorker: Run): Promise<{ converted: number; archived: number }> {
  return asWorker(async (tx) => {
    const [lock] = await tx.$queryRaw<{ taken: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtextextended('template-conversion', 0)) AS taken`;
    if (!lock?.taken) return { converted: 0, archived: 0 };
    let converted = 0;
    let archived = 0;
    for (;;) {
      const rows = await tx.$queryRaw<LegacyRow[]>`SELECT * FROM app.legacy_template_versions()`;
      if (rows.length === 0) break;
      for (const row of rows) {
        const item =
          catalogueItem(row.template_code) ??
          (row.custom_kind
            ? customTemplate({ code: row.template_code, name: row.custom_name ?? '', kind: row.custom_kind as CustomTemplateKind, date: '' })
            : undefined);
        const zones = item ? convertLegacy(item, row.source) : null;
        if (zones) {
          const [done] = await tx.$queryRaw<{ done: boolean }[]>`SELECT app.convert_template_version(${row.id}::uuid, ${storedSource(zones)}) AS done`;
          if (done?.done) converted += 1;
        } else {
          const [told] = await tx.$queryRaw<{ told: boolean }[]>`SELECT app.archive_template_version(${row.id}::uuid) AS told`;
          if (told?.told) archived += 1;
        }
      }
    }
    if (archived > 0) await tx.$executeRaw`SELECT app.tell_templates_archived()`;
    return { converted, archived };
  });
}
