import {
  backupCodes,
  linkInfo,
  loginResponse,
  partnerSession,
  proofNeeded,
  REQUEST_BODIES,
  setupDone,
  staffSessionAnswer,
  totpKey,
  totpSetup,
  webauthnOptions,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, type Type } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Anonymous, AnyStaff, Partner, StaffEvenLocked } from '../../platform/access/access';
import type { Actor } from '../../platform/database/actor';
import { Database } from '../../platform/database/database';
import { currentActor } from '../../platform/http/context';
import { NoTransaction } from '../../platform/http/transaction.interceptor';
import { Links } from './links';
import { Locks } from './locks';
import { Proofs } from './proofs';
import { Sessions, type AccountPortal } from './sessions';
import { SignIn } from './sign-in';
import { SessionViews } from './views';

/** The same routes for both portals, each with its own cookie, its own accounts and its own rules. */
export function authController(portal: AccountPortal): Type {
  const bodies = REQUEST_BODIES[portal];
  // Who is there is told behind the lock screen too: a greeting, nothing else.
  const SignedIn = portal === 'staff' ? StaffEvenLocked : Partner;
  type Body_<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;

  @ApiTags('auth')
  @Controller(`${portal}/auth`)
  class AuthController {
    constructor(
      @Inject(SignIn) private readonly signIn: SignIn,
      @Inject(Links) private readonly links: Links,
      @Inject(Sessions) private readonly sessions: Sessions,
      @Inject(SessionViews) private readonly views: SessionViews,
      @Inject(Locks) private readonly locks: Locks,
    ) {}

    @Get('session')
    @SignedIn()
    @NoTransaction()
    @ApiOkResponse({ standardSchema: portal === 'staff' ? staffSessionAnswer : partnerSession })
    session() {
      const actor = currentActor() as Extract<Actor, { kind: 'staff' | 'partner' }>;
      if (actor.session?.locked) return this.locks.greeting(actor.userId);
      return actor.kind === 'staff' ? this.views.staff(actor) : this.views.partner(actor);
    }

    @Post('login')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(200)
    @ApiOkResponse({ standardSchema: loginResponse })
    login(@Body({ schema: bodies['POST /auth/login'] }) body: Body_<'POST /auth/login'>) {
      return this.signIn.login(portal, body);
    }

    @Post('two-factor')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(200)
    @ApiOkResponse({ standardSchema: loginResponse })
    secondFactor(@Body({ schema: bodies['POST /auth/two-factor'] }) body: Body_<'POST /auth/two-factor'>) {
      return this.signIn.secondFactor(portal, body);
    }

    @Post('two-factor/webauthn')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(200)
    @ApiOkResponse({ standardSchema: webauthnOptions })
    keyOptions() {
      return this.signIn.keyOptions(portal);
    }

    @Post('setup/totp')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(200)
    @ApiOkResponse({ standardSchema: totpSetup })
    startSetup() {
      return this.signIn.startSetup(portal);
    }

    @Post('setup/totp/verify')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(200)
    @ApiOkResponse({ standardSchema: setupDone })
    finishSetup(@Body({ schema: bodies['POST /auth/setup/totp/verify'] }) { code }: Body_<'POST /auth/setup/totp/verify'>) {
      return this.signIn.finishSetup(portal, code);
    }

    @Post('logout')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(204)
    @ApiNoContentResponse()
    logout() {
      return this.sessions.close(portal);
    }

    @Post('forgot-password')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(204)
    @ApiNoContentResponse()
    forgot(@Body({ schema: bodies['POST /auth/forgot-password'] }) body: Body_<'POST /auth/forgot-password'>) {
      return this.signIn.forgot(portal, body);
    }

    @Get('reset/:token')
    @Anonymous(portal)
    @NoTransaction()
    @ApiOkResponse({ standardSchema: linkInfo })
    resetInfo(@Param('token') token: string) {
      return this.links.info(portal, 'RESET', token);
    }

    @Post('reset/:token')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(204)
    @ApiNoContentResponse()
    reset(@Param('token') token: string, @Body({ schema: bodies['POST /auth/reset/:token'] }) { password }: Body_<'POST /auth/reset/:token'>) {
      return this.links.reset(portal, token, password);
    }

    @Get('invitation/:token')
    @Anonymous(portal)
    @NoTransaction()
    @ApiOkResponse({ standardSchema: linkInfo })
    invitationInfo(@Param('token') token: string) {
      return this.links.info(portal, 'INVITATION', token);
    }

    @Post('invitation/:token/password')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(200)
    @ApiOkResponse({ standardSchema: totpKey })
    choosePassword(
      @Param('token') token: string,
      @Body({ schema: bodies['POST /auth/invitation/:token/password'] }) { password }: Body_<'POST /auth/invitation/:token/password'>,
    ) {
      return this.links.choosePassword(portal, token, password);
    }

    @Post('invitation/:token/totp')
    @Anonymous(portal)
    @NoTransaction()
    @HttpCode(200)
    @ApiOkResponse({ standardSchema: backupCodes })
    verifyTotp(
      @Param('token') token: string,
      @Body({ schema: bodies['POST /auth/invitation/:token/totp'] }) { code }: Body_<'POST /auth/invitation/:token/totp'>,
    ) {
      return this.links.verifyTotp(portal, token, code);
    }
  }
  // Two classes of the same name would share their descriptions.
  Object.defineProperty(AuthController, 'name', { value: portal === 'staff' ? 'StaffAuthController' : 'PartnerAuthController' });
  return AuthController;
}

const proofBody = REQUEST_BODIES.staff['POST /auth/proof'];
/** Of the team only: nothing of the creditors needs it. */
@ApiTags('auth')
@Controller('staff/auth/proof')
export class ProofController {
  constructor(@Inject(Proofs) private readonly proofs: Proofs) {}

  @Get()
  @AnyStaff()
  @NoTransaction()
  @ApiOkResponse({ standardSchema: proofNeeded })
  needed() {
    return this.proofs.needed(currentActor() as Extract<Actor, { kind: 'staff' }>);
  }

  @Post('webauthn')
  @AnyStaff()
  @NoTransaction()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: webauthnOptions })
  keyOptions() {
    return this.proofs.keyOptions(currentActor() as Extract<Actor, { kind: 'staff' }>);
  }

  @Post()
  @AnyStaff()
  @NoTransaction()
  @HttpCode(204)
  @ApiNoContentResponse()
  give(@Body({ schema: proofBody }) body: z.infer<typeof proofBody>) {
    return this.proofs.give(currentActor() as Extract<Actor, { kind: 'staff' }>, body);
  }
}

const unlockBody = REQUEST_BODIES.staff['POST /auth/unlock'];
/** Lock screen of the espace (12/12/2026): of the team only. */
@ApiTags('auth')
@Controller('staff/auth')
export class LockController {
  constructor(@Inject(Locks) private readonly locks: Locks) {}

  @Post('lock')
  @AnyStaff()
  @NoTransaction()
  @HttpCode(204)
  @ApiNoContentResponse()
  lock() {
    return this.locks.lock(currentActor() as Extract<Actor, { kind: 'staff' }>);
  }

  /** The session is read here, locked as it is: the cookie alone says whose it is. */
  @Post('unlock')
  @Anonymous('staff')
  @NoTransaction()
  @HttpCode(204)
  @ApiNoContentResponse()
  unlock(@Body({ schema: unlockBody }) { code }: z.infer<typeof unlockBody>) {
    return this.locks.unlock(code);
  }
}

const preferencesBody = REQUEST_BODIES.staff['PUT /auth/preferences'];
@ApiTags('auth')
@Controller('staff/auth/preferences')
export class PreferencesController {
  constructor(@Inject(Database) private readonly database: Database) {}

  @Put()
  @AnyStaff()
  @HttpCode(204)
  @ApiNoContentResponse()
  async save(@Body({ schema: preferencesBody }) body: z.infer<typeof preferencesBody>) {
    const { userId: id } = currentActor() as Extract<Actor, { kind: 'staff' }>;
    const { display, ...rest } = body;
    await this.database.tx.user.update({ where: { id }, data: rest, select: { id: true } });
    // The display settings through their function only: nobody else reads them (DECISIONS.md, 28/11/2026).
    if (display) await this.database.tx.$executeRaw`SELECT app.save_display(${JSON.stringify(display)}::jsonb, ${rest.theme}::user_theme)`;
  }
}

const partnerPreferencesBody = REQUEST_BODIES.partner['PUT /auth/preferences'];
/** The theme and the display settings of the creditors' portal, kept in the profile instead of the device. */
@ApiTags('auth')
@Controller('partner/auth/preferences')
export class PartnerPreferencesController {
  constructor(@Inject(Database) private readonly database: Database) {}

  @Put()
  @Partner()
  @HttpCode(204)
  @ApiNoContentResponse()
  async save(@Body({ schema: partnerPreferencesBody }) body: z.infer<typeof partnerPreferencesBody>) {
    await this.database.tx.$executeRaw`SELECT app.save_display(${JSON.stringify(body.display)}::jsonb, ${body.theme}::user_theme)`;
  }
}
