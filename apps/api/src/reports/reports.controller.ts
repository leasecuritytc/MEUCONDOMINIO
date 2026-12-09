import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { reportCancelSchema, reportCloseSchema, reportGenerateSchema, reportRequestInputSchema } from '@s3c/contracts';
import { parseBody } from '../common/validation';
import type { PlatformActor } from '../platform/admins.service';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx, Identity } from '../tenancy/ctx.decorator';
import { PlatformAdmin, RequirePermission } from '../tenancy/decorators';
import type { IdentityContext, RequestContext } from '../tenancy/request-context';
import { ReportsService } from './reports.service';

const uuid = new ParseUUIDPipe();
const actor = (id: IdentityContext): PlatformActor => ({ userId: id.platformUserId!, ip: id.ip, userAgent: id.userAgent, sessionId: id.sessionId });

/** O condomínio SOLICITA relatório ou documentação; nunca vê o documento (ADR-0022). */
@Controller('reports/requests')
@UseGuards(AuthGuard)
export class ReportRequestsController {
  constructor(private readonly svc: ReportsService) {}

  @Get()
  @RequirePermission('report.request')
  mine(@Ctx() ctx: RequestContext) {
    return this.svc.mine(ctx);
  }

  @Post()
  @RequirePermission('report.request')
  open(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.open(ctx, parseBody(reportRequestInputSchema, body));
  }

  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermission('report.request')
  cancel(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.cancel(ctx, id, parseBody(reportCancelSchema, body).reason);
  }
}

/** Relatórios, documentação e dashboard: exclusivos do superadmin único, sem escopo delegável. */
@Controller('platform/reports')
@UseGuards(AuthGuard)
@PlatformAdmin()
export class PlatformReportsController {
  constructor(private readonly svc: ReportsService) {}

  @Get('requests')
  requests(@Query('status') status?: string) {
    return this.svc.platformRequests(status);
  }

  @Post('requests/:id/start')
  @HttpCode(204)
  start(@Identity() id: IdentityContext, @Param('id', uuid) rid: string) {
    return this.svc.start(actor(id), rid);
  }

  @Post('requests/:id/close')
  @HttpCode(204)
  close(@Identity() id: IdentityContext, @Param('id', uuid) rid: string, @Body() body: unknown) {
    const b = parseBody(reportCloseSchema, body);
    return this.svc.close(actor(id), rid, b.outcome, b.note);
  }

  @Post('documents')
  generate(@Identity() id: IdentityContext, @Body() body: unknown) {
    return this.svc.generate(actor(id), parseBody(reportGenerateSchema, body));
  }

  @Get('documents')
  documents(@Query('tenantId') tenantId?: string) {
    return this.svc.documents(tenantId && /^[0-9a-f-]{36}$/i.test(tenantId) ? tenantId : undefined);
  }

  @Get('documents/:id')
  document(@Identity() id: IdentityContext, @Param('id', uuid) did: string) {
    return this.svc.document(actor(id), did);
  }

  @Get('dashboard')
  dashboard() {
    return this.svc.dashboard();
  }
}
