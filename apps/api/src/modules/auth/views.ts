import { displayOf, formatSiren, type DisplaySettings, type PartnerSession, type Session, type ThemeChoice } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../platform/database/actor';
import { Database, type Transaction } from '../../platform/database/database';
import { unauthorized } from '../../platform/errors/api-error';
import { Locks } from './locks';

type Staff = Extract<Actor, { kind: 'staff' }>;
type Partner = Extract<Actor, { kind: 'partner' }>;
const initialsOf = (name: string) =>
  name
    .split(/[\s'’-]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join('');

/**
 * One's own display settings, through app.my_display(): they may tell that someone sees badly, so no role reads the
 * column (DECISIONS.md, 28/11/2026). `displayChosen`: kept in the profile once, so that the first sign-in on a device
 * keeps what was chosen on its sign-in page instead.
 */
async function displayIn(tx: Transaction): Promise<{ theme: ThemeChoice; display: DisplaySettings; displayChosen: boolean }> {
  const [mine] = await tx.$queryRaw<{ display: unknown; theme: ThemeChoice }[]>`SELECT display, theme FROM app.my_display()`;
  if (!mine) throw unauthorized();
  const kept = typeof mine.display === 'object' && mine.display !== null ? Object.keys(mine.display).length > 0 : false;
  return { theme: mine.theme, display: displayOf(mine.display), displayChosen: kept };
}

/** What each portal knows of the person in front of it, read with their own rights. */
@Injectable()
export class SessionViews {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Locks) private readonly locks: Locks,
  ) {}

  async staff(actor: Staff): Promise<Session> {
    // Read by the sign-in, which alone sees the codes; before the rest, one transaction after the other.
    const unlockCode = await this.locks.hasCode(actor.userId);
    return this.database.run(actor, async (tx) => {
      const me = await tx.user.findUnique({
        where: { id: actor.userId },
        select: {
          firstName: true,
          lastName: true,
          email: true,
          login: true,
          role: true,
          extension: true,
          density: true,
          menuCollapsed: true,
          menuClosedGroups: true,
        },
      });
      // Closed between the reading of the cookie and this one: PostgreSQL shows nothing to nobody.
      if (!me) throw unauthorized();
      // A delegate is told those given to their role (the administrative one goes to the Developer and to the manager); the
      // others, which kinds are open. They hold while a Director is in office, whoever gave them (question 379).
      // The Developer has the rights of the Director in his own name (19/12/2026): told the open kinds, as him.
      const delegate = me.role === 'COLLECTION_MANAGER';
      const inOffice = (await tx.user.count({ where: { role: 'DIRECTOR', status: 'ACTIVE' } })) > 0;
      const open = await tx.delegation.findMany({
        where: { withdrawnAt: null, ...(inOffice ? {} : { id: { in: [] } }), ...(delegate ? { delegateRole: me.role } : {}) },
        select: { kind: true, grantedBy: { select: { firstName: true, lastName: true } } },
        orderBy: [{ kind: 'asc' }, { grantedAt: 'asc' }],
      });
      // The Director named in the banner: the one who gave the delegation, even gone since, or else the first one in office.
      const director =
        (delegate ? open[0]?.grantedBy : undefined) ??
        (await tx.user.findFirst({
          where: { role: 'DIRECTOR', status: 'ACTIVE' },
          orderBy: { createdAt: 'asc' },
          select: { firstName: true, lastName: true },
        }));
      const { density, menuCollapsed, menuClosedGroups, ...person } = me;
      const { theme, display, displayChosen } = await displayIn(tx);
      return {
        userId: actor.userId,
        ...person,
        activeDelegations: [...new Set(open.map((delegation) => delegation.kind))],
        directorName: director ? `${director.firstName} ${director.lastName}` : '',
        twoFactorEnabled: actor.session?.secondFactor ?? false,
        preferences: { theme, density, display, displayChosen, menuCollapsed, menuClosedGroups },
        unlockCode,
      };
    });
  }

  partner(actor: Partner): Promise<PartnerSession> {
    return this.database.run(actor, async (tx) => {
      const me = await tx.user.findUnique({ where: { id: actor.userId }, select: { firstName: true, lastName: true, email: true } });
      const creditor = await tx.creditor.findUnique({ where: { id: actor.creditorId }, select: { id: true, name: true, siren: true } });
      if (!me || !creditor) throw unauthorized();
      const [officer] = await tx.$queryRaw<{ name: string | null }[]>`SELECT app.portal_officer() AS name`;
      return {
        userId: actor.userId,
        ...me,
        creditor: { id: creditor.id, name: creditor.name, initials: initialsOf(creditor.name), siren: formatSiren(creditor.siren ?? '') },
        officer: officer?.name ?? '',
        preferences: await displayIn(tx),
      };
    });
  }
}
