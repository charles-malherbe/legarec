import type { CaseListItem } from '@legarec/contracts';

export const STATUS_LABELS: Record<CaseListItem['status'], string> = {
  NEW: 'Nouveau',
  OVERDUE: 'En retard',
  REMINDER: 'En relance',
  FORMAL_NOTICE: 'Mise en demeure',
  PROMISE: 'Promesse',
  PLAN: 'Échéancier',
  DISPUTE: 'Contesté',
  ON_HOLD: 'Suspendu',
  INSOLVENCY: 'Procédure collective',
  UNREACHABLE: 'Injoignable',
  LITIGATION: 'Contentieux',
  SETTLED: 'Réglé',
  LOST: 'Irrécouvrable',
};
