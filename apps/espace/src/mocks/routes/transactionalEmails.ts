import { TRANSACTIONAL_EMAILS, type Session } from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { guarded, notFound } from '../http';

type Info = { request: Request; params: Record<string, unknown> };
const FOLDER = '../../../../api/src/emails/__snapshots__/apercu/';
/**
 * « E-mails transactionnels » (13/12/2026), as the API renders them with the demonstration (`apps/api/src/emails/demonstration.ts`):
 * the files its test writes and checks, read as they are (the subject, a blank line, the HTML).
 */
const RENDERED = import.meta.glob<string>('../../../../api/src/emails/__snapshots__/apercu/*.html', { query: '?raw', import: 'default', eager: true });
const rendered = (id: string) => {
  const text = RENDERED[`${FOLDER}${id}.html`];
  if (text === undefined) return null;
  const cut = text.indexOf('\n\n');
  return { subject: text.slice(0, cut), html: text.slice(cut + 2) };
};
/** As the API: the whole team reads them, as the templates; a reminder by e-mail is a template of « Recouvrement », unknown here. */
const staff = (session: Session) => session.role !== 'CREDITOR';

export const transactionalEmailHandlers = [
  http.get(
    '/api/transactional-emails',
    guarded(staff, () => HttpResponse.json({ items: TRANSACTIONAL_EMAILS.map((item) => ({ ...item, subject: rendered(item.id)?.subject ?? '' })) })),
  ),
  http.get(
    '/api/transactional-emails/:id/preview',
    guarded<Info>(staff, ({ params }) => {
      const found = TRANSACTIONAL_EMAILS.find((item) => item.id === params.id);
      const email = found && rendered(found.id);
      return email ? HttpResponse.json(email) : notFound();
    }),
  ),
];
