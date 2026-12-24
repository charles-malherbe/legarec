import {
  ACTIVITY_LABELS,
  directs,
  GOAL_LABELS,
  isReservedAddress,
  type ActivityGoal,
  type ActivityKind,
  type Agent,
  type Member,
  type MemberActivity,
  type membersData,
  type Role,
  type Session,
  type teamData,
} from '@legarec/contracts';
import type { z } from 'zod';
import { count, euros } from '../../lib/cases';
import { capital, dayText } from '../../lib/days';
import { counted } from '../../lib/groups';
import type { Figure } from '../../ui/kit';
import type { Tone } from '../../ui/theme';

export type Team = z.infer<typeof teamData>;
export type Members = z.infer<typeof membersData>;
export type TeamPeriod = 'day' | 'week' | 'month';
export const TEAM_PERIODS: { value: TeamPeriod; label: string; span: string; during: string }[] = [
  { value: 'day', label: 'Aujourd’hui', span: '', during: 'aujourd’hui' },
  { value: 'week', label: '7 jours', span: '7 derniers jours', during: 'sur 7 jours' },
  { value: 'month', label: '30 jours', span: '30 derniers jours', during: 'sur 30 jours' },
];
export const PRESENCE_TONE: Record<Agent['presence'], Tone> = { CALL: 'success', AVAILABLE: 'info', PAUSE: 'warning', AWAY: 'neutral' };
const shareText = (part: number, whole: number) => `${Math.round((part / Math.max(1, whole)) * 100)} %`;

/** Promises are read by Legarec from the call sheets and the plans: known without the telephony when the answer says so. */
export const knowsPromises = (data: Team) => data.telephony === true || data.promises === true;
/** The figures of the team (TeamPage.tsx of the web portal): what only 3CX knows is never shown as if it were known. */
export function activityFigures(data: Team, period: TeamPeriod): Figure[] {
  const total = (key: 'calls' | 'goal' | 'reached' | 'promises' | 'promisedAmount' | 'cashed') => data.agents.reduce((sum, item) => sum + item[key], 0);
  const kept = data.summary?.promisesKept ?? data.promisesKept ?? null;
  const goal = period === 'month' ? data.cashGoal : null;
  const unknown = (label: string) => ({ label, value: '—', sub: 'avec la téléphonie (3CX)' });
  const phoned = data.telephony === true;
  return [
    phoned ? { label: 'Appels passés', value: `${count(total('calls'))} / ${count(total('goal'))}`, sub: 'objectif de l’équipe' } : unknown('Appels passés'),
    phoned
      ? { label: 'Taux de joignabilité', value: shareText(total('reached'), total('calls')), sub: `${count(total('reached'))} débiteurs joints` }
      : unknown('Taux de joignabilité'),
    knowsPromises(data)
      ? {
          label: 'Promesses obtenues',
          value: `${count(total('promises'))} · ${euros(total('promisedAmount'))}`,
          sub: kept === null ? 'fiches d’appel et échéanciers' : `${kept} % tenues sur 30 jours`,
        }
      : unknown('Promesses obtenues'),
    { label: 'Encaissé', value: euros(total('cashed')), sub: goal ? `objectif ${euros(goal)} par mois` : 'paiements reçus sur la période', tone: 'success' },
    phoned ? { label: 'Durée moyenne', value: data.summary?.averageDuration ?? '—', sub: 'par appel abouti' } : unknown('Durée moyenne'),
  ];
}
/** The lines of a manager: the same that the columns of the web portal show, with or without 3CX. */
export function agentFacts(agent: Agent, data: Team): { label: string; value: string }[] {
  const phoned = data.telephony === true;
  return [
    ...(phoned
      ? [
          { label: 'Appels passés', value: agent.goal ? `${count(agent.calls)} / ${count(agent.goal)}` : 'Absent' },
          { label: 'Joints', value: agent.calls ? `${agent.reached} · ${shareText(agent.reached, agent.calls)}` : '—' },
        ]
      : [{ label: 'Portefeuille suivi', value: agent.book }]),
    ...(knowsPromises(data) ? [{ label: 'Promesses', value: agent.promises ? `${agent.promises} · ${euros(agent.promisedAmount)}` : '—' }] : []),
    { label: 'Encaissé', value: agent.cashed ? euros(agent.cashed) : '—' },
    ...(phoned ? [{ label: 'Durée moyenne', value: agent.average }] : []),
  ];
}

export type MemberKind = 'team' | 'creditors' | 'pending';
export const MEMBER_KINDS: { value: MemberKind; label: string }[] = [
  { value: 'team', label: 'Équipe' },
  { value: 'creditors', label: 'Créanciers' },
  { value: 'pending', label: 'Invitations' },
];
export const isOfKind = (kind: MemberKind, { status, role }: Pick<Member, 'status' | 'role'>) =>
  kind === 'pending' ? status === 'INVITED' : status !== 'INVITED' && (role === 'CREDITOR') === (kind === 'creditors');
export const MEMBER_STATUS: Record<Member['status'], { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Actif', tone: 'success' },
  INVITED: { label: 'Invitation envoyée', tone: 'info' },
  DISABLED: { label: 'Désactivé', tone: 'neutral' },
};
export function memberFigures(members: Member[]): Figure[] {
  const active = (list: Member[]) => list.filter((item) => item.status === 'ACTIVE');
  const of = (kind: MemberKind) => members.filter((item) => isOfKind(kind, item));
  const team = of('team');
  const off = team.length - active(team).length;
  const partners = of('creditors');
  const firms = new Set(partners.map((item) => item.creditor).filter(Boolean)).size;
  const exposed = active(members).filter((item) => !item.twoFactor);
  const mandatory = exposed.filter((item) => item.twoFactorRequired).length;
  const pending = of('pending').length;
  return [
    { label: 'Équipe active', value: `${active(team).length} / ${team.length}`, sub: off ? `dont ${counted(off, 'désactivé')}` : 'comptes internes' },
    { label: 'Accès créanciers', value: count(active(partners).length), sub: partners.length ? `pour ${counted(firms, 'créancier')}` : 'aucun accès ouvert' },
    {
      label: '2FA à activer',
      value: count(exposed.length),
      tone: exposed.length ? 'warning' : 'success',
      sub: mandatory ? `dont ${counted(mandatory, 'obligatoire')}` : exposed.length ? 'aucune obligatoire' : 'tous les comptes actifs protégés',
    },
    { label: 'Invitations', value: count(pending), sub: pending ? 'en attente d’activation' : 'aucune en attente' },
  ];
}

export const KINDS = Object.keys(ACTIVITY_LABELS) as ActivityKind[];
export const actionsText = (total: number) => (total === 0 ? 'aucune action' : counted(total, 'action'));
/** The actions of a collaborator, month by month: the calendar of the web portal has no room on a phone. */
export function byMonth({ days }: Pick<MemberActivity, 'days'>): { label: string; total: number }[] {
  const months = new Map<string, number>();
  for (const day of days) {
    const month = day.day.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + KINDS.reduce((sum, kind) => sum + day[kind], 0));
  }
  return [...months]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, total]) => ({ label: capital(dayText(`${month}-01`, { month: 'long', year: 'numeric' })), total }));
}
export function goalText({ id, done, goal }: ActivityGoal): string {
  if (id === 'calls') return `${count(done)} sur ${count(goal)} attendus depuis le début du mois`;
  if (id === 'promises') return `${count(done)} sur ${count(goal)} arrivées à échéance sur 30 jours`;
  return `${euros(done)} sur l’objectif mensuel du cabinet, ${euros(goal)}`;
}
export const goalLabel = (goal: ActivityGoal) => GOAL_LABELS[goal.id];

export const STAFF: Role[] = ['CLAIMS_OFFICER', 'COLLECTION_MANAGER', 'DIRECTOR', 'DEVELOPER'];
export const MISSIONS: Record<Role, string> = {
  DEVELOPER: 'Administration technique de la plateforme.',
  DIRECTOR: 'Pilotage global et décisions stratégiques.',
  COLLECTION_MANAGER: 'Encadrement de l’équipe et validation des actions sensibles.',
  CLAIMS_OFFICER: 'Traitement des dossiers au quotidien.',
  CREDITOR: 'Accès en lecture à ses dossiers, dépôt de créances, messagerie avec le gestionnaire.',
};
type Viewer = Pick<Session, 'userId' | 'role'>;
/** What the person may do to an account, as the web portal shows it; the API decides. */
export function rightsOn(item: Member, { canDisable, canSupport }: Pick<Members, 'canDisable' | 'canSupport'>, user: Viewer) {
  const self = item.id === user.userId;
  const director = directs(user.role);
  const roleLocked = !canDisable
    ? 'Votre rôle ne permet pas de changer celui de ce compte.'
    : item.role === 'CREDITOR'
      ? 'Un compte créancier garde ce rôle.'
      : item.role === 'DIRECTOR'
        ? 'Le rôle du Directeur ne se change pas.'
        : self
          ? 'Vous ne pouvez pas changer votre propre rôle.'
          : item.status === 'INVITED'
            ? 'Le rôle se change une fois l’invitation acceptée.'
            : item.status === 'DISABLED'
              ? 'Réactivez le compte pour changer son rôle.'
              : '';
  return {
    /** Why the role stays as it is; empty when it may change. */
    roleLocked,
    editable: canDisable && item.status !== 'DISABLED' && (item.role !== 'DIRECTOR' || director) && (!self || director),
    supported: canSupport && item.status === 'ACTIVE' && !self && !(item.role === 'DIRECTOR' && user.role === 'COLLECTION_MANAGER'),
    requires: !item.twoFactorRequired && (item.role !== 'DIRECTOR' || director),
    resets: item.twoFactor && (director || item.role === 'CREDITOR'),
    removable: canDisable && item.status !== 'INVITED' && item.role !== 'DIRECTOR' && !self,
    /** Individual figures: for the Director and the manager, on those who work on the cases. */
    followed:
      (director || user.role === 'COLLECTION_MANAGER') && (item.role === 'CLAIMS_OFFICER' || item.role === 'COLLECTION_MANAGER') && item.status !== 'INVITED',
  };
}
/** Why an address is refused to a new account; undefined when it may be used. */
export function addressProblem(email: string, partner: boolean): string | undefined {
  const typed = email.trim();
  if (partner) return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/iu.test(typed) ? undefined : 'Adresse e-mail invalide (nom@entreprise.fr).';
  if (isReservedAddress(typed.split('@')[0] ?? '')) return 'Adresse partagée réservée : choisissez une adresse nominative (initiales@legarec.fr).';
  return /^[^\s@]+@legarec\.fr$/iu.test(typed) ? undefined : 'Adresse @legarec.fr attendue (initiales@legarec.fr).';
}
