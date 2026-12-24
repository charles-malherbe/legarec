import { companyName, formatCents, fullName, type CaseDetail } from '@legarec/contracts';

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

export { refusalOf, type Refusal } from '../../lib/refusals';
/** Who may send beyond the cap of contacts, with a reason (question 214): the API and PostgreSQL ask it again. */
export const mayOverride = (role: string) => role === 'COLLECTION_MANAGER' || role === 'DIRECTOR';
