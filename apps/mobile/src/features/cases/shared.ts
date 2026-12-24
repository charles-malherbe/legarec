import { companyName, formatCents, fullName, SENDING_REFUSALS, sendingRefusal, type CaseDetail } from '@legarec/contracts';
import { ApiError } from '../../lib/client';

export interface SheetProps {
  data: CaseDetail;
  onClose: () => void;
}
export const nameOf = (data: Pick<CaseDetail, 'name' | 'isIndividual'>) => (data.isIndividual ? fullName(data.name) : companyName(data.name));
export const caseOf = (data: CaseDetail) => `${nameOf(data)} · ${data.reference}`;
export const exact = (cents: number) => formatCents(cents, { decimals: 'always' });
/** A number that receives an SMS: a French mobile, or a number abroad (as the API). */
export const isMobile = (value: string) => /^(0[67]\d{8}|\+[1-9]\d{6,14})$/u.test(value.replace(/[\s.]/gu, ''));
export const valuesOf = (data: CaseDetail, kind: 'EMAIL' | 'PHONE') => data.contacts.filter((item) => item.kind === kind).map((item) => item.value);
export const issuesOf = (error: { issues: { path: PropertyKey[]; message: string }[] }) =>
  Object.fromEntries(error.issues.map((issue) => [String(issue.path[0]), issue.message])) as Record<string, string | undefined>;

/** The refusals that are no rule of the reminders, in the words of the web portal. */
const OTHERS: Record<string, string> = {
  STOPPED: 'ce numéro a répondu STOP : il ne reçoit plus de SMS',
  NO_MAILBOX: 'vous n’avez pas encore de boîte e-mail OVH prête : le Directeur la crée dans Paramètres techniques',
  QUOTA: 'le nombre de messages de l’heure est atteint pour votre boîte',
};
export interface Refusal {
  code: string;
  text: string;
}
/** Why nothing has left, in the words of the firm; null for any other failure. */
export function refusalOf(error: unknown): Refusal | null {
  if (!(error instanceof ApiError) || (error.status !== 409 && error.status !== 429) || !error.code) return null;
  const known = sendingRefusal.safeParse(error.code);
  const text = known.success ? SENDING_REFUSALS[known.data] : OTHERS[error.code];
  return text ? { code: error.code, text } : null;
}
/** Who may send beyond the cap of contacts, with a reason (question 214): the API and PostgreSQL ask it again. */
export const mayOverride = (role: string) => role === 'COLLECTION_MANAGER' || role === 'DIRECTOR';
