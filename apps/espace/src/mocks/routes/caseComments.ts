import { caseCommentBody, caseCommentChange, caseCommentDeletion, type CaseComments, type Session } from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { ACCOUNTS } from '../accounts';
import { done, forbidden, guarded, notFound, readsCases } from '../http';

/** A case as « Commentaires » reads it: given by the simulation of the cases, which knows who reads and who acts. */
export interface CommentedCase {
  id: string;
  canAct: boolean;
  /** The numbers of its invoices. */
  invoices: string[];
  /** Its colleague, who may be cited on it. */
  officerId?: string | null;
  /** A line of its history, in the name of the session (and for the Director, for the delegated Developer). */
  note: (title: string, detail: string) => void;
}
type Stored = {
  id: string;
  caseId: string;
  invoiceNumber: string | null;
  text: string;
  authorId: string;
  author: string;
  onBehalfOf: string | null;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
};
type Info = { request: Request; params: Record<string, unknown> };

/** An invoice of the simulation is named by its case and its number, as the API names it by its own id. */
const invoiceId = (caseId: string, number: string) => `${caseId}:${number}`;
/** The comments of the demonstration, on Bâtiplus SAS: one on the debtor by Camille Laurent, one on an invoice by
 * the delegated Developer, for the Director. */
const seed = (): Stored[] => [
  {
    id: 'cm-demo-2',
    caseId: 'demo',
    invoiceNumber: 'F-2026-0745',
    text: 'Le comptable dit avoir reçu un avoir partiel sur cette facture : demander la copie au créancier avant la prochaine relance.',
    authorId: 'dev',
    author: 'Nora Petit',
    onBehalfOf: 'Marie Dubreuil',
    createdAt: '2026-12-15T15:42:00+01:00',
    editedAt: null,
    deleted: false,
  },
  {
    id: 'cm-demo-1',
    caseId: 'demo',
    invoiceNumber: null,
    text: 'Interlocuteur courtois mais lent : préférer le téléphone le matin, avant 10 h.\nLe gérant signe seul les échéanciers.',
    authorId: 'cl',
    author: 'Camille Laurent',
    onBehalfOf: null,
    createdAt: '2026-12-12T09:15:00+01:00',
    editedAt: null,
    deleted: false,
  },
];
let comments = seed();
export const resetCaseComments = () => {
  comments = seed();
};

/** The comments of a case as « Dossier remis au créancier » checks them: neither deleted nor changed since they were shown. */
export const commentsStand = (caseId: string, asked: readonly { id: string; editedAt: string | null }[]) =>
  asked.every((wanted) => comments.some((item) => item.id === wanted.id && item.caseId === caseId && !item.deleted && item.editedAt === wanted.editedAt));

const shown = (found: CommentedCase, session: Session): CaseComments => ({
  canWrite: found.canAct,
  invoices: found.invoices.map((number) => ({ id: invoiceId(found.id, number), number })),
  // As `app.case_colleagues`: the Directors, the Collection manager and the colleague of the case, oneself apart.
  colleagues: found.canAct
    ? ACCOUNTS.filter(
        (account) =>
          account.userId !== session.userId &&
          (account.role === 'DIRECTOR' || account.role === 'COLLECTION_MANAGER' || (found.officerId != null && account.userId === found.officerId)),
      ).map((account) => ({ id: account.userId, name: `${account.firstName} ${account.lastName}` }))
    : [],
  items: comments
    .filter((item) => item.caseId === found.id && !item.deleted && (!item.invoiceNumber || found.invoices.includes(item.invoiceNumber)))
    .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((item) => ({
      id: item.id,
      invoiceId: item.invoiceNumber ? invoiceId(found.id, item.invoiceNumber) : null,
      invoiceNumber: item.invoiceNumber,
      text: item.text,
      author: item.author,
      onBehalfOf: item.onBehalfOf,
      createdAt: item.createdAt,
      editedAt: item.editedAt,
      mine: found.canAct && item.authorId === session.userId,
    })),
});

/**
 * « Commentaires » of a case (17/12/2026), as the API: read with the case, written on a case one acts on, changed and
 * deleted by their author alone; a case one does not read is not found.
 */
export const caseCommentHandlers = (find: (id: unknown, session: Session) => CommentedCase | null) => {
  /** One's own comment, on a case one acts on. */
  const own = (info: Info, session: Session): Stored | Response => {
    const found = find(info.params.id, session);
    if (!found) return notFound();
    const comment = comments.find((item) => item.id === info.params.commentId && item.caseId === found.id);
    if (!comment) return notFound();
    return found.canAct && comment.authorId === session.userId ? comment : forbidden();
  };
  return [
    http.get(
      '/api/cases/:id/comments',
      guarded<Info>(readsCases, ({ params }, session) => {
        const found = find(params.id, session);
        return found ? HttpResponse.json(shown(found, session)) : notFound();
      }),
    ),
    http.post(
      '/api/cases/:id/comments',
      guarded<Info>(readsCases, async ({ params, request }, session) => {
        const found = find(params.id, session);
        if (!found) return notFound();
        if (!found.canAct) return forbidden();
        const parsed = caseCommentBody.safeParse(await request.json());
        if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: ['text'] }, { status: 422 });
        const number = parsed.data.invoiceId ? found.invoices.find((entry) => invoiceId(found.id, entry) === parsed.data.invoiceId) : null;
        if (number === undefined) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        const id = crypto.randomUUID();
        comments.push({
          id,
          caseId: found.id,
          invoiceNumber: number,
          text: parsed.data.text,
          authorId: session.userId,
          author: `${session.firstName} ${session.lastName}`,
          onBehalfOf: session.role === 'DEVELOPER' ? (session.directorName ?? null) : null,
          createdAt: new Date().toISOString(),
          editedAt: null,
          deleted: false,
        });
        found.note('Commentaire interne', number ? `Sur la facture ${number}` : 'Sur le débiteur');
        return HttpResponse.json({ id }, { status: 201 });
      }),
    ),
    http.put(
      '/api/cases/:id/comments/:commentId',
      guarded<Info>(readsCases, async (info, session) => {
        const comment = own(info, session);
        if (comment instanceof Response) return comment;
        const parsed = caseCommentChange.safeParse(await info.request.json());
        if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: ['text'] }, { status: 422 });
        if (comment.deleted) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        if (comment.text !== parsed.data.text) Object.assign(comment, { text: parsed.data.text, editedAt: new Date().toISOString() });
        return done();
      }),
    ),
    http.put(
      '/api/cases/:id/comments/:commentId/deleted',
      guarded<Info>(readsCases, async (info, session) => {
        const comment = own(info, session);
        if (comment instanceof Response) return comment;
        const parsed = caseCommentDeletion.safeParse(await info.request.json());
        if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: ['deleted'] }, { status: 422 });
        if (comment.deleted === parsed.data.deleted) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        comment.deleted = parsed.data.deleted;
        return done();
      }),
    ),
  ];
};
