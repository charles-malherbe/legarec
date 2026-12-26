import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { CONFIG, type Config } from '../config/config';
import type { Actor } from '../database/actor';
import { forbidden, unauthorized } from '../errors/api-error';
import { CENTS_HEADER, FirmCents } from '../cents';
import { setCurrentActor, setRequestCents } from '../http/context';
import { acceptsOrigin } from '../http/origin';
import { ACCESS, ACTOR_RESOLVER, allow, isOpen, type AccessRule, type ActorResolver } from './access';
import { Maintenance, MAINTENANCE_ENDS_HEADER, MAINTENANCE_STARTS_HEADER, passesMaintenance, underMaintenance } from './maintenance';
import { PROOF, requireProof } from './proof';

export interface AppRequest extends Request {
  requestId: string;
  actor: Actor;
}

/** Refuses by default: no rule, no answer. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ACTOR_RESOLVER) private readonly resolver: ActorResolver,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(Maintenance) private readonly maintenance: Maintenance,
    @Inject(FirmCents) private readonly cents: FirmCents,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS, [context.getHandler(), context.getClass()]);
    if (!access) throw forbidden();
    const request = context.switchToHttp().getRequest<AppRequest>();
    // From the rule of the route, however its path was written.
    if (!acceptsOrigin(access.portal, request.method, request.headers.origin, this.config)) throw forbidden();
    const actor = allow(access, isOpen(access) ? null : await this.resolver.resolve(access.portal, request as never, access));
    if (actor === null) throw unauthorized();
    if (actor === false) throw forbidden();
    // Before the rights of the route: during a maintenance, only the Directors and the Developers are answered. Its
    // state comes from the dates at each request (17/12/2026): a scheduled start and an automatic end need no task.
    const maintenance = access.portal === 'health' || access.portal === 'hook' || access.portal === 'docs' ? null : await this.maintenance.state();
    if (maintenance?.on && !passesMaintenance(access, actor)) throw underMaintenance(maintenance);
    if (this.reflector.getAllAndOverride<boolean | undefined>(PROOF, [context.getHandler(), context.getClass()])) requireProof(actor);
    request.actor = actor;
    setCurrentActor(actor);
    // « Séparateur des centimes » (14/12/2026): for what the route writes, and told to the screen that asked.
    if (access.portal !== 'health') {
      const separator = await this.cents.read();
      setRequestCents(separator);
      const response = context.switchToHttp().getResponse<Response>();
      response.setHeader(CENTS_HEADER, separator);
      // « Prévenir les utilisateurs » (17/12/2026): a scheduled start is announced by the screens with a banner.
      if (maintenance?.planned) {
        response.setHeader(MAINTENANCE_STARTS_HEADER, maintenance.planned.startsAt);
        if (maintenance.planned.endsAt) response.setHeader(MAINTENANCE_ENDS_HEADER, maintenance.planned.endsAt);
      }
    }
    return true;
  }
}
