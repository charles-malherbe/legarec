import { All, Body, Controller, Get, Headers, Param, Post, Put, Query, Req, Res, Scope, type ExecutionContext, type Type } from '@nestjs/common';
import { DiscoveryModule, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Config } from '../config/config';
import type { Actor } from '../database/actor';
import { Commits, NoTransaction } from '../http/transaction.interceptor';
import {
  ACCESS,
  allow,
  Anonymous,
  AnyStaff,
  Debtor,
  Docs,
  Health,
  Hook,
  Open,
  Partner,
  Public,
  ServiceAccount,
  Staff,
  StaffOrDelegate,
  type AccessRule,
} from './access';
import { AccessGuard } from './access.guard';
import type { Maintenance } from './maintenance';
import type { FirmCents } from '../cents';
import type { CentsSeparator, MaintenanceState } from '@legarec/contracts';
import { checkRoutes, routesOf } from './routes';

type StaffActor = Extract<Actor, { kind: 'staff' }>;
const staff = (role: StaffActor['role'], delegations: StaffActor['delegations'] = []): StaffActor => ({ kind: 'staff', userId: 'u', role, delegations });
const ACTORS: Record<string, Actor> = {
  director: staff('DIRECTOR'),
  manager: staff('COLLECTION_MANAGER', ['ADMINISTRATIVE']),
  managerAlone: staff('COLLECTION_MANAGER'),
  developer: staff('DEVELOPER', ['TECHNICAL']),
  officer: staff('CLAIMS_OFFICER'),
  partner: { kind: 'partner', userId: 'p', creditorId: 'c' },
  debtor: { kind: 'debtor', debtorId: 'd' },
  service: { kind: 'service', accountId: 's', scopes: ['calls'] },
  // Never found by a session: none of them may pass for a signed-in person.
  anonymous: { kind: 'anonymous' },
  public: { kind: 'public' },
  hook: { kind: 'hook' },
  worker: { kind: 'worker', job: 'x' },
  retention: { kind: 'retention' },
};
const allowed = (rule: AccessRule) =>
  Object.entries(ACTORS)
    .filter(([, actor]) => allow(rule, actor))
    .map(([name]) => name);

describe('rules', () => {
  it.each<[string, AccessRule, string[]]>([
    ['any collaborator', { portal: 'staff' }, ['director', 'manager', 'managerAlone', 'developer', 'officer']],
    // The Developer has the rights of the Director (19/12/2026).
    ['the Director', { portal: 'staff', roles: ['DIRECTOR'] }, ['director', 'developer']],
    ['the team of the cases', { portal: 'staff', roles: ['COLLECTION_MANAGER', 'CLAIMS_OFFICER'] }, ['manager', 'managerAlone', 'officer']],
    [
      'the Director or the administrative delegate',
      { portal: 'staff', roles: ['DIRECTOR'], delegations: ['ADMINISTRATIVE'] },
      ['director', 'manager', 'developer'],
    ],
    ['the Director or the technical delegate', { portal: 'staff', roles: ['DIRECTOR'], delegations: ['TECHNICAL'] }, ['director', 'developer']],
    // A list of roles left empty opens to nobody, not to everybody.
    ['no role at all', { portal: 'staff', roles: [] }, []],
    ['a delegate alone', { portal: 'staff', roles: [], delegations: ['TECHNICAL'] }, ['developer']],
    ['a creditor', { portal: 'partner' }, ['partner']],
    ['a debtor', { portal: 'debtor' }, ['debtor']],
    ['a service account', { portal: 'service', scope: 'calls' }, ['service']],
  ])('open to %s and to nobody else', (_who, rule, expected) => {
    expect(allowed(rule)).toEqual(expected);
    expect(allow(rule, null)).toBeNull();
  });

  it.each<[AccessRule, Actor['kind']]>([
    [{ portal: 'staff', anonymous: true }, 'anonymous'],
    [{ portal: 'partner', anonymous: true }, 'anonymous'],
    [{ portal: 'debtor', anonymous: true }, 'anonymous'],
    [{ portal: 'public' }, 'public'],
    [{ portal: 'health' }, 'public'],
    [{ portal: 'docs' }, 'public'],
    [{ portal: 'hook' }, 'hook'],
  ])('give the rights of %j to everyone, a signed-in person included', (rule, kind) => {
    for (const actor of [null, ...Object.values(ACTORS)]) expect(allow(rule, actor)).toEqual({ kind });
  });

  it('mark an action done for the Director, and only that one', () => {
    const rule: AccessRule = { portal: 'staff', roles: ['DIRECTOR'], delegations: ['ADMINISTRATIVE'] };
    expect(allow(rule, ACTORS.manager!)).toEqual({ ...ACTORS.manager, actingFor: 'ADMINISTRATIVE' });
    expect(allow(rule, ACTORS.director!)).toEqual(ACTORS.director);
    // The Developer acts in his own name (19/12/2026).
    expect(allow(rule, ACTORS.developer!)).toEqual(ACTORS.developer);
    // The right comes from the role here: nothing is done for someone else.
    expect(allow({ portal: 'staff', roles: ['COLLECTION_MANAGER'], delegations: ['ADMINISTRATIVE'] }, ACTORS.manager!)).toEqual(ACTORS.manager);
    expect(allow({ portal: 'staff' }, ACTORS.manager!)).toEqual(ACTORS.manager);
    // The actor of the session itself is left as it was for the next request.
    expect(ACTORS.manager).not.toHaveProperty('actingFor');
  });

  it('are written by the decorators as they are named', () => {
    class Named {
      @Staff('DIRECTOR') director() {}
      @StaffOrDelegate('TECHNICAL', 'DIRECTOR') delegate() {}
      @AnyStaff() any() {}
      @Partner() partner() {}
      @Debtor() debtor() {}
      @Anonymous('partner') anonymous() {}
      @Public() public() {}
      @Hook() hook() {}
      @ServiceAccount('STATUS') service() {}
      @Health() health() {}
      @Open() open() {}
      @Docs() docs() {}
    }
    const reflector = new Reflector();
    const written = Object.getOwnPropertyNames(Named.prototype)
      .filter((name) => name !== 'constructor')
      .map((name) => [name, reflector.get<AccessRule>(ACCESS, (Named.prototype as unknown as Record<string, () => void>)[name]!)]);
    expect(Object.fromEntries(written)).toEqual({
      director: { portal: 'staff', roles: ['DIRECTOR'] },
      delegate: { portal: 'staff', roles: ['DIRECTOR'], delegations: ['TECHNICAL'] },
      any: { portal: 'staff' },
      partner: { portal: 'partner' },
      debtor: { portal: 'debtor' },
      anonymous: { portal: 'partner', anonymous: true },
      public: { portal: 'public' },
      hook: { portal: 'hook' },
      service: { portal: 'service', scope: 'STATUS' },
      health: { portal: 'health' },
      open: { portal: 'open' },
      docs: { portal: 'docs' },
    });
  });

  it('open /open to an API key alone, and nothing else to it', () => {
    const key: Actor = { ...(ACTORS.director as Extract<Actor, { kind: 'staff' }>), apiKey: 'k' };
    expect(allow({ portal: 'open' }, key)).toEqual(key);
    for (const actor of Object.values(ACTORS)) expect(allow({ portal: 'open' }, actor)).toBe(false);
    for (const rule of [{ portal: 'staff' }, { portal: 'staff', roles: ['DIRECTOR'] }, { portal: 'partner' }] as AccessRule[])
      expect(allow(rule, key)).toBe(false);
  });

  it('keep a service account to its scopes', () => {
    const account: Actor = { kind: 'service', accountId: 's', scopes: ['calls'] };
    expect(allow({ portal: 'service', scope: 'calls' }, account)).toBeTruthy();
    expect(allow({ portal: 'service', scope: 'secrets' }, account)).toBe(false);
    expect(allow({ portal: 'service', scope: 'calls' }, { ...account, scopes: [] })).toBe(false);
  });
});

const CONFIG = { STAFF_PORTAL_URL: 'https://staff.test', PARTNER_PORTAL_URL: 'https://partner.test', DEBTOR_PORTAL_URL: 'https://debtor.test' } as Config;

describe('guard', () => {
  class Routes {
    @AnyStaff() staff() {}
    @Partner() partner() {}
    @Anonymous('staff') anonymous() {}
    @Public() public() {}
    @Hook() hook() {}
    @Health() health() {}
    open() {}
  }
  const request = (handler: () => void, type: Type = Routes) => {
    const http = { method: 'GET', headers: {} } as Record<string, unknown>;
    const sent = new Map<string, string>();
    const answer = { setHeader: (name: string, value: string) => sent.set(name, value) };
    return {
      http,
      sent,
      context: {
        getHandler: () => handler,
        getClass: () => type,
        switchToHttp: () => ({ getRequest: () => http, getResponse: () => answer }),
      } as unknown as ExecutionContext,
    };
  };
  const { prototype } = Routes;
  /** Stands for the switch of Paramètres techniques › Maintenance. */
  const maintenance = (closed: boolean, planned: MaintenanceState['planned'] = null) =>
    ({ state: () => Promise.resolve({ on: closed, startsAt: null, endsAt: null, message: null, planned }) }) as unknown as Maintenance;
  /** Stands for « Séparateur des centimes » of Paramètres du cabinet › Cabinet. */
  const cents = (separator: CentsSeparator = 'point') => ({ read: () => Promise.resolve(separator) }) as unknown as FirmCents;
  const guard = (actor: Actor | null, closed = false, separator: CentsSeparator = 'point', planned: MaintenanceState['planned'] = null) => {
    const resolve = vi.fn(() => Promise.resolve(actor));
    return { resolve, guard: new AccessGuard(new Reflector(), { resolve }, CONFIG, maintenance(closed, planned), cents(separator)) };
  };

  it('refuses a route without any rule, even to the Director, without looking who calls', async () => {
    const { guard: target, resolve } = guard(ACTORS.director!);
    const { context, http } = request(prototype.open);
    await expect(target.canActivate(context)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(resolve).not.toHaveBeenCalled();
    expect(http.actor).toBeUndefined();
  });

  it('asks who calls for the portal of the route, and keeps the answer for the transaction', async () => {
    const { guard: target, resolve } = guard(ACTORS.partner!);
    const { context, http } = request(prototype.partner);
    expect(await target.canActivate(context)).toBe(true);
    expect(resolve).toHaveBeenCalledExactlyOnceWith('partner', http, expect.objectContaining({ portal: 'partner' }));
    expect(http.actor).toEqual(ACTORS.partner);
  });

  it('answers 401 to a stranger and 403 to the wrong person, and names no actor', async () => {
    const stranger = request(prototype.staff);
    await expect(guard(null).guard.canActivate(stranger.context)).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    const wrong = request(prototype.staff);
    await expect(guard(ACTORS.partner!).guard.canActivate(wrong.context)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect([stranger.http.actor, wrong.http.actor]).toEqual([undefined, undefined]);
  });

  it.each(['anonymous', 'public', 'hook', 'health'] as const)('never reads a session on a route open to all (%s)', async (name) => {
    const { guard: target, resolve } = guard(ACTORS.director!);
    const { context, http } = request(prototype[name]);
    expect(await target.canActivate(context)).toBe(true);
    expect(resolve).not.toHaveBeenCalled();
    expect((http.actor as Actor).kind).toBe(name === 'health' ? 'public' : name);
  });

  it.each([
    ['another portal', 'POST', 'https://partner.test'],
    ['no origin at all', 'POST', undefined],
    ['no origin at all', 'DELETE', undefined],
    ['another site', 'GET', 'https://exemple.test'],
  ])('checks the origin again, from the rule of the route: %s, %s', async (_what, method, origin) => {
    const { guard: target, resolve } = guard(ACTORS.director!);
    const { context, http } = request(prototype.staff);
    Object.assign(http, { method, headers: { origin } });
    await expect(target.canActivate(context)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(resolve).not.toHaveBeenCalled();
    Object.assign(http, { headers: { origin: 'https://staff.test' } });
    expect(await target.canActivate(context)).toBe(true);
  });

  it('answers only the Directors and the Developers during a maintenance (12/12/2026), and keeps the sign-in and the hooks open', async () => {
    for (const role of ['DIRECTOR', 'DEVELOPER'] as const)
      expect(await guard(staff(role), true).guard.canActivate(request(prototype.staff).context)).toBe(true);
    for (const role of ['COLLECTION_MANAGER', 'CLAIMS_OFFICER'] as const) {
      await expect(guard(staff(role), true).guard.canActivate(request(prototype.staff).context)).rejects.toMatchObject({ status: 503, code: 'MAINTENANCE' });
      expect(await guard(staff(role)).guard.canActivate(request(prototype.staff).context)).toBe(true);
    }
    await expect(guard({ kind: 'partner', userId: 'u', creditorId: 'c' }, true).guard.canActivate(request(prototype.partner).context)).rejects.toMatchObject({
      status: 503,
    });
    await expect(guard(null, true).guard.canActivate(request(prototype.public).context)).rejects.toMatchObject({ status: 503 });
    for (const open of [prototype.anonymous, prototype.hook, prototype.health])
      expect(await guard(null, true).guard.canActivate(request(open).context)).toBe(true);
  });

  it('tells the screen the separator of the amounts chosen by the firm (14/12/2026), once someone is let in', async () => {
    const allowed = request(prototype.partner);
    expect(await guard(ACTORS.partner!, false, 'comma').guard.canActivate(allowed.context)).toBe(true);
    expect(allowed.sent.get('X-Cents-Separator')).toBe('comma');
    const refused = request(prototype.staff);
    await expect(guard(null, false, 'comma').guard.canActivate(refused.context)).rejects.toMatchObject({ status: 401 });
    expect(refused.sent.size).toBe(0);
  });

  it('announces a scheduled maintenance to whoever is let in, during « Prévenir les utilisateurs » (17/12/2026)', async () => {
    const planned = { startsAt: '2026-12-18T21:00:00.000Z', endsAt: '2026-12-19T05:00:00.000Z' };
    for (const [actor, prototypeOf] of [
      [staff('CLAIMS_OFFICER'), prototype.staff],
      [ACTORS.partner!, prototype.partner],
    ] as const) {
      const allowed = request(prototypeOf);
      expect(await guard(actor, false, 'point', planned).guard.canActivate(allowed.context)).toBe(true);
      expect(allowed.sent.get('X-Maintenance-Starts')).toBe(planned.startsAt);
      expect(allowed.sent.get('X-Maintenance-Ends')).toBe(planned.endsAt);
    }
    const quiet = request(prototype.staff);
    expect(await guard(staff('CLAIMS_OFFICER')).guard.canActivate(quiet.context)).toBe(true);
    expect(quiet.sent.has('X-Maintenance-Starts')).toBe(false);
  });

  it('lets nobody in until the sessions exist', async () => {
    const target = new AccessGuard(new Reflector(), { resolve: () => Promise.resolve(null) }, CONFIG, maintenance(false), cents());
    await expect(target.canActivate(request(prototype.staff).context)).rejects.toMatchObject({ status: 401 });
  });
});

describe('routes', () => {
  const routes = async (...controllers: Type[]) => {
    const module = await Test.createTestingModule({ imports: [DiscoveryModule], controllers }).compile();
    const found = routesOf(module);
    await module.close();
    return found;
  };
  const ids = async (...controllers: Type[]) => (await routes(...controllers)).map((route) => route.id).sort();
  const refused = async (...controllers: Type[]) => {
    const found = await routes(...controllers);
    try {
      checkRoutes(found);
      return [];
    } catch (error) {
      return (error as Error).message
        .replace('Routes refused: ', '')
        .split('; ')
        .map((fault) => fault.split(': ')[0]!);
    }
  };

  it('are found one by one: lists of paths, every method, inherited and request-scoped handlers', async () => {
    @Controller(['staff/many', 'staff/several'])
    class Many {
      @Get(['a', 'b/c'])
      @AnyStaff()
      list() {}
      @All('any')
      @AnyStaff()
      any() {}
    }
    class Base {
      @Put('inherited')
      @AnyStaff()
      inherited() {}
    }
    @Controller('staff/child')
    class Child extends Base {
      helper() {}
    }
    @Controller({ path: 'staff/scoped', scope: Scope.REQUEST })
    class Scoped {
      @Post(':id/action')
      @AnyStaff()
      act() {}
    }
    expect(await ids(Many, Child, Scoped)).toEqual([
      'ALL /staff/many/any',
      'ALL /staff/several/any',
      'GET /staff/many/a',
      'GET /staff/many/b/c',
      'GET /staff/several/a',
      'GET /staff/several/b/c',
      'POST /staff/scoped/:id/action',
      'PUT /staff/child/inherited',
    ]);
    // A route that answers every method would commit on a reading, without origin nor key.
    expect(await refused(Many, Child, Scoped)).toEqual(['ALL /staff/many/any', 'ALL /staff/several/any']);
  });

  it('need a rule each, wherever they come from', async () => {
    @Controller('staff/mixed')
    class Mixed {
      @Get('ruled')
      @AnyStaff()
      ruled() {}
      @Get(['one', 'two'])
      forgotten() {}
      @All('any')
      any() {}
    }
    class Base {
      @Get('inherited')
      inherited() {}
    }
    @Controller('staff/child')
    class Child extends Base {}
    @Controller({ path: 'staff/scoped', scope: Scope.REQUEST })
    class Scoped {
      @Get()
      open() {}
    }
    expect((await refused(Mixed, Child, Scoped)).sort()).toEqual([
      'ALL /staff/mixed/any',
      'GET /staff/child/inherited',
      'GET /staff/mixed/one',
      'GET /staff/mixed/two',
      'GET /staff/scoped',
    ]);
  });

  it('follow the rule of their class, unless they have their own', async () => {
    @Controller('staff/ruled')
    @AnyStaff()
    class Ruled {
      @Get()
      inside() {}
      @Get('narrow')
      @Staff('DIRECTOR')
      narrow() {}
    }
    expect((await routes(Ruled)).map(({ id, access }) => [id, access])).toEqual([
      ['GET /staff/ruled', { portal: 'staff' }],
      ['GET /staff/ruled/narrow', { portal: 'staff', roles: ['DIRECTOR'] }],
    ]);
    expect(await refused(Ruled)).toEqual([]);
  });

  it('cannot leave the prefix of their portal, by any of their paths', async () => {
    @Controller(['staff/both', 'partner/both'])
    class Both {
      @Get()
      @AnyStaff()
      read() {}
    }
    @Controller(':portal/any')
    class Anywhere {
      @Get()
      @AnyStaff()
      read() {}
    }
    @Controller()
    class Root {
      @Get('staffroom')
      @AnyStaff()
      lookAlike() {}
      @Get('Staff/upper')
      @AnyStaff()
      upper() {}
      @Get('staff/public')
      @Public()
      open() {}
      @Get('public')
      @Public()
      fine() {}
      @Get('staff/health')
      @Health()
      health() {}
    }
    expect((await refused(Both, Anywhere, Root)).sort()).toEqual([
      'GET /:portal/any',
      'GET /Staff/upper',
      'GET /partner/both',
      'GET /staff/health',
      'GET /staff/public',
      'GET /staffroom',
    ]);
  });

  it.each<[AccessRule, string]>([
    [{ portal: 'staff' }, '/staff'],
    [{ portal: 'partner' }, '/partner'],
    [{ portal: 'debtor' }, '/debtor'],
    [{ portal: 'public' }, '/public'],
    [{ portal: 'hook' }, '/hooks'],
    [{ portal: 'service', scope: 'x' }, '/service'],
    [{ portal: 'health' }, '/health'],
    [{ portal: 'open' }, '/open'],
    [{ portal: 'docs' }, '/docs'],
  ])('keep %j under %s', (access, prefix) => {
    const route = (id: string, rule: AccessRule | undefined = access) => ({
      id,
      access: rule,
      commits: false,
      ownTransactions: false,
      proof: false,
      unchecked: [],
    });
    expect(() => checkRoutes([route(`GET ${prefix}`), route(`GET ${prefix}/x`)])).not.toThrow();
    for (const other of ['/staff', '/partner', '/debtor', '/public', '/hooks', '/service', '/health', '/open', '/docs', '/'].filter((path) => path !== prefix))
      expect(() => checkRoutes([route(`GET ${other}/x`)]), other).toThrow(`GET ${other}/x`);
    expect(() => checkRoutes([route(`GET ${prefix}x`)])).toThrow(`GET ${prefix}x`);
    expect(() => checkRoutes([{ ...route(`GET ${prefix}/x`), access: undefined }])).toThrow(`GET ${prefix}/x: no access rule`);
  });

  it('cannot commit where the key would be ignored, nor read a body, a query or the request itself unchecked', async () => {
    @Controller('staff/silent')
    class Silent {
      @Get('reading')
      @AnyStaff()
      @Commits()
      reading() {}
      @Post('apart')
      @AnyStaff()
      @Commits()
      @NoTransaction()
      apart() {}
      @Post('body')
      @AnyStaff()
      body(@Body() _body: unknown) {}
      @Get('query')
      @AnyStaff()
      query(@Query() _query: unknown) {}
      @Post('whole')
      @AnyStaff()
      whole(@Req() _request: unknown) {}
      @Get('header')
      @AnyStaff()
      header(@Headers('x-any') _header: unknown) {}
      @Get('own')
      @AnyStaff()
      own(@Res() _response: unknown) {}
      @Post('fine/:id')
      @AnyStaff()
      @Commits()
      fine(@Param('id') _id: string, @Body({ schema: z.object({}) }) _body: unknown) {}
    }
    @Controller('partner/login')
    class Login {
      @Post()
      @Anonymous('partner')
      @Commits()
      login() {}
    }
    @Controller('hooks/provider')
    class Provider {
      @Post()
      @Hook()
      @Commits()
      receive() {}
    }
    expect((await refused(Silent, Login, Provider)).sort()).toEqual([
      'GET /staff/silent/header',
      'GET /staff/silent/own',
      'GET /staff/silent/query',
      'GET /staff/silent/reading',
      'POST /hooks/provider',
      'POST /partner/login',
      'POST /staff/silent/apart',
      'POST /staff/silent/body',
      'POST /staff/silent/whole',
    ]);
  });
});
