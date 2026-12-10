import { CSV_TYPE, exportFileName, holdsDelegation, type Session } from '@legarec/contracts';
import { HttpResponse } from 'msw';
import { currentSession } from './state';

export const unauthorized = () => HttpResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
export const forbidden = () => HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 });
export const notFound = () => HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
export const done = () => new HttpResponse(null, { status: 204 });
/** An export, as the API gives it: a CSV under a neutral name (`packages/contracts`, `toCsv`). */
export const csvFile = (text: string, list: Parameters<typeof exportFileName>[0]) =>
  new HttpResponse(text, {
    headers: {
      'content-type': CSV_TYPE,
      'content-disposition': `attachment; filename="${exportFileName(list, new Date().toISOString().slice(0, 10))}"`,
    },
  });

/** Wraps a handler so that it only runs for a signed-in user allowed by `allow`. */
export function guarded<Info extends { request: Request }>(
  allow: (session: Session) => boolean,
  resolve: (info: Info, session: Session) => Response | Promise<Response>,
) {
  return async (info: Info) => {
    const session = currentSession();
    if (!session) return unauthorized();
    return allow(session) ? resolve(info, session) : forbidden();
  };
}
export const staffWithCases = (session: Session) => session.role !== 'DEVELOPER' && session.role !== 'CREDITOR';
/** As the API: the list and a case, the creditors, also read by the Developer for the Director with the administrative delegation (question 275). */
export const readsCases = (session: Session) => staffWithCases(session) || (session.role === 'DEVELOPER' && holdsDelegation(session, 'ADMINISTRATIVE'));
