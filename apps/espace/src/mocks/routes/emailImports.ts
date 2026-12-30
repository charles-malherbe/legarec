import { EMAIL_IMPORT_FIRST_DAY, emailImportAsk, formatDate, importsLetters, todayInParis, type EmailImportRun } from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { done, guarded } from '../http';
import { importedEmail } from './cases';

type Info = { request: Request; params: Record<string, unknown> };
let lastRun: EmailImportRun | null = null;
let added = false;
export const resetEmailImports = () => {
  lastRun = null;
  added = false;
};
const now = () => {
  const text = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }).format(new Date());
  return `${formatDate(todayInParis())} à ${text.slice(-5)}`;
};

/** « Importer depuis Resend » (30/12/2026), as the API and its worker, at once: two e-mails made up, one for Bâtiplus SAS. */
export const emailImportHandlers = [
  http.get(
    '/api/emails/imports',
    guarded<Info>(importsLetters, () => HttpResponse.json({ run: lastRun })),
  ),
  http.post(
    '/api/emails/imports',
    guarded<Info>(importsLetters, async ({ request }, session) => {
      const parsed = emailImportAsk.safeParse(await request.json().catch(() => null));
      if (!parsed.success || parsed.data.since < EMAIL_IMPORT_FIRST_DAY || parsed.data.since > todayInParis())
        return HttpResponse.json({ code: 'INVALID', fields: ['since'] }, { status: 422 });
      const { since } = parsed.data;
      const at = now();
      lastRun = {
        state: 'DONE',
        since: formatDate(since),
        askedAt: at,
        finishedAt: at,
        read: 2,
        added: added ? 0 : 1,
        known: added ? 1 : 0,
        several: 0,
        failure: null,
      };
      if (!added) importedEmail('demo', session, 'Votre dossier en cours');
      added = true;
      audit(session, `Import des e-mails de Resend demandé depuis le ${formatDate(since)}`, 'ADMINISTRATIVE');
      return done();
    }),
  ),
];
