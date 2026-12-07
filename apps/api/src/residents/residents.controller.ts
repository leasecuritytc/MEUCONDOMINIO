import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import {
  createResidentLinkSchema,
  rejectRegistrationSchema,
  REGISTRATION_STATUSES,
  residentSignupSchema,
  type CreatedResidentLink,
  type RegistrationListItem,
  type RegistrationStatus,
  type ResidentLinkItem,
  type ResidentLinkPublicView,
  type ResidentSignupSettings,
} from '@s3c/contracts';
import type { Request } from 'express';
import { z } from 'zod';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx, Identity } from '../tenancy/ctx.decorator';
import { PlatformAdmin, RequirePermission } from '../tenancy/decorators';
import type { IdentityContext, RequestContext } from '../tenancy/request-context';
import { ResidentsService } from './residents.service';

const uuid = new ParseUUIDPipe();

/** Síndico e administração: links de cadastro (geral ou por bloco) e aprovação dos cadastros enviados. */
@Controller('residents')
@UseGuards(AuthGuard)
export class ResidentsController {
  constructor(private readonly svc: ResidentsService) {}

  @Get('settings')
  @RequirePermission('people.read')
  settings(@Ctx() ctx: RequestContext): Promise<ResidentSignupSettings> {
    return this.svc.settings(ctx);
  }

  @Get('links')
  @RequirePermission('people.write')
  links(@Ctx() ctx: RequestContext): Promise<ResidentLinkItem[]> {
    return this.svc.links(ctx);
  }

  @Post('links')
  @RequirePermission('people.write')
  createLink(@Ctx() ctx: RequestContext, @Body() body: unknown): Promise<CreatedResidentLink> {
    return this.svc.createLink(ctx, parseBody(createResidentLinkSchema, body));
  }

  @Post('links/:id/revoke')
  @HttpCode(204)
  @RequirePermission('people.write')
  revoke(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string): Promise<void> {
    return this.svc.revokeLink(ctx, id);
  }

  @Get('registrations')
  @RequirePermission('people.write')
  registrations(@Ctx() ctx: RequestContext, @Query('status') status?: string): Promise<RegistrationListItem[]> {
    const s = (REGISTRATION_STATUSES as readonly string[]).includes(status ?? '') ? (status as RegistrationStatus) : 'pending';
    return this.svc.registrations(ctx, s);
  }

  @Post('registrations/:id/approve')
  @HttpCode(200)
  @RequirePermission('people.write')
  approve(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.approve(ctx, id);
  }

  @Post('registrations/:id/reject')
  @HttpCode(204)
  @RequirePermission('people.write')
  reject(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown): Promise<void> {
    return this.svc.reject(ctx, id, parseBody(rejectRegistrationSchema, body).reason);
  }
}

/** Superadmin: libera ou bloqueia o cadastro de moradores por link em cada condomínio. */
@Controller('platform/tenants/:tenantId/resident-signup')
@UseGuards(AuthGuard)
@PlatformAdmin()
export class PlatformResidentSignupController {
  constructor(private readonly svc: ResidentsService) {}

  @Get()
  get(@Param('tenantId', uuid) tenantId: string): Promise<ResidentSignupSettings> {
    return this.svc.platformSettings(tenantId);
  }

  @Post()
  @HttpCode(200)
  set(@Identity() id: IdentityContext, @Param('tenantId', uuid) tenantId: string, @Body() body: unknown): Promise<ResidentSignupSettings> {
    return this.svc.setEnabled(id, tenantId, parseBody(z.object({ enabled: z.boolean() }), body).enabled);
  }
}

/**
 * Página pública do morador. O token vai no cabeçalho x-resident-token (fora da URL da API e dos logs);
 * ele é a credencial. Sem conta, sem CPF.
 */
@Controller('public/resident-signup')
export class PublicResidentSignupController {
  constructor(private readonly svc: ResidentsService) {}

  @Get()
  view(@Headers('x-resident-token') token: string): Promise<ResidentLinkPublicView> {
    return this.svc.publicView(String(token ?? ''));
  }

  @Post()
  @HttpCode(201)
  submit(@Headers('x-resident-token') token: string, @Body() body: unknown, @Req() req: Request) {
    return this.svc.submit(String(token ?? ''), parseBody(residentSignupSchema, body), {
      ip: req.ip ?? '',
      userAgent: String(req.headers['user-agent'] ?? ''),
    });
  }
}
