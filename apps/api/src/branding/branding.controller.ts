import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Res, UseGuards } from '@nestjs/common';
import { brandingInputSchema, brandingResetSchema, type PlatformBrandingView, type TenantBrandingView } from '@s3c/contracts';
import type { Response } from 'express';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx, Identity } from '../tenancy/ctx.decorator';
import { PlatformAdmin, RequirePermission } from '../tenancy/decorators';
import type { IdentityContext, RequestContext } from '../tenancy/request-context';
import { BrandingService, type BrandingActor, type BrandingLogo } from './branding.service';

const uuid = new ParseUUIDPipe();
const actor = (id: IdentityContext): BrandingActor => ({ userId: id.platformUserId!, ip: id.ip, userAgent: id.userAgent, sessionId: id.sessionId });

/** Logo servido com cabeçalhos que impedem execução de conteúdo (SVG incluso) e farejamento de tipo. */
function sendLogo(res: Response, logo: BrandingLogo): void {
  res.setHeader('content-type', logo.mime);
  res.setHeader('content-length', String(logo.bytes.length));
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('content-disposition', 'inline; filename="logo"');
  res.setHeader('cache-control', 'private, max-age=86400');
  res.setHeader('etag', `"${logo.sha256}"`);
  res.end(logo.bytes);
}

/** Identidade do condomínio ativo: todos do condomínio leem. Não há rota de escrita aqui. */
@Controller('branding')
@UseGuards(AuthGuard)
export class BrandingController {
  constructor(private readonly svc: BrandingService) {}

  @Get()
  @RequirePermission('tenant.read')
  get(@Ctx() ctx: RequestContext): Promise<TenantBrandingView> {
    return this.svc.forTenant(ctx);
  }

  @Get('logo')
  @RequirePermission('tenant.read')
  async logo(@Ctx() ctx: RequestContext, @Res() res: Response): Promise<void> {
    sendLogo(res, await this.svc.tenantLogo(ctx));
  }
}

/** Painel de identidade visual: @PlatformAdmin sem @PlatformScope = exclusivo do superadmin único (ADR-0022), com MFA. */
@Controller('platform/branding')
@UseGuards(AuthGuard)
@PlatformAdmin()
export class PlatformBrandingController {
  constructor(private readonly svc: BrandingService) {}

  @Get('tenants/:tenantId')
  get(@Param('tenantId', uuid) tenantId: string): Promise<PlatformBrandingView> {
    return this.svc.forPlatform(tenantId);
  }

  @Get('tenants/:tenantId/logo')
  async logo(@Param('tenantId', uuid) tenantId: string, @Res() res: Response): Promise<void> {
    sendLogo(res, await this.svc.platformLogo(tenantId));
  }

  @Put('tenants/:tenantId')
  save(@Identity() id: IdentityContext, @Param('tenantId', uuid) tenantId: string, @Body() body: unknown): Promise<PlatformBrandingView> {
    return this.svc.save(actor(id), tenantId, parseBody(brandingInputSchema, body));
  }

  @Post('tenants/:tenantId/reset')
  reset(@Identity() id: IdentityContext, @Param('tenantId', uuid) tenantId: string, @Body() body: unknown): Promise<PlatformBrandingView> {
    return this.svc.reset(actor(id), tenantId, parseBody(brandingResetSchema, body));
  }
}
