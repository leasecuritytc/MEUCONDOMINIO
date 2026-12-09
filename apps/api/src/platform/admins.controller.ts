import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { platformAdminInputSchema, platformAdminRevokeSchema, platformAdminScopesSchema } from '@s3c/contracts';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Identity } from '../tenancy/ctx.decorator';
import { FreshMfa, PlatformAdmin } from '../tenancy/decorators';
import type { IdentityContext } from '../tenancy/request-context';
import { PlatformAdminsService, type PlatformActor } from './admins.service';

const uuid = new ParseUUIDPipe();
const actor = (id: IdentityContext): PlatformActor => ({ userId: id.platformUserId!, ip: id.ip, userAgent: id.userAgent, sessionId: id.sessionId });

/**
 * Admins subordinados (ADR-0022). Só o superadmin único; sem @PlatformScope, nunca delegável.
 * Criar ou ampliar acesso exige MFA confirmado nos últimos 5 minutos.
 */
@Controller('platform/admins')
@UseGuards(AuthGuard)
@PlatformAdmin()
export class PlatformAdminsController {
  constructor(private readonly svc: PlatformAdminsService) {}

  @Get()
  list() {
    return this.svc.list();
  }

  @Post()
  @FreshMfa()
  create(@Identity() id: IdentityContext, @Body() body: unknown) {
    return this.svc.create(actor(id), parseBody(platformAdminInputSchema, body));
  }

  @Post(':userId/scopes')
  @HttpCode(204)
  @FreshMfa()
  scopes(@Identity() id: IdentityContext, @Param('userId', uuid) userId: string, @Body() body: unknown) {
    return this.svc.changeScopes(actor(id), userId, parseBody(platformAdminScopesSchema, body).scopes);
  }

  @Post(':userId/revoke')
  @HttpCode(204)
  revoke(@Identity() id: IdentityContext, @Param('userId', uuid) userId: string, @Body() body: unknown) {
    return this.svc.revoke(actor(id), userId, parseBody(platformAdminRevokeSchema, body).reason);
  }
}
