import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { incidentAnpdSchema, incidentAssessSchema, incidentCloseSchema, incidentInputSchema, incidentNoteSchema, incidentSubjectsSchema, lgpdRequestInputSchema, lgpdResolveSchema } from '@s3c/contracts';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx, Identity } from '../tenancy/ctx.decorator';
import { PlatformAdmin, PlatformScope, RequirePermission } from '../tenancy/decorators';
import type { IdentityContext, RequestContext } from '../tenancy/request-context';
import { IncidentsService } from './incidents.service';
import { LgpdService, type ActorLike, type AuditFilter } from './lgpd.service';

const uuid = new ParseUUIDPipe();
const actor = (id: IdentityContext): ActorLike => ({ userId: id.platformUserId!, ip: id.ip, userAgent: id.userAgent, sessionId: id.sessionId });
const clean = (v?: string) => (v && /^[\w.:@-]{1,80}$/.test(v) ? v : undefined);
const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const filter = (q: Record<string, string | undefined>): AuditFilter => ({
  tenantId: q.tenantId && /^[0-9a-f-]{36}$/i.test(q.tenantId) ? q.tenantId : undefined,
  action: clean(q.action), actor: q.actor && /^[0-9a-f-]{36}$/i.test(q.actor) ? q.actor : undefined,
  outcome: q.outcome && ['success', 'denied', 'error'].includes(q.outcome) ? q.outcome : undefined, from: date(q.from), to: date(q.to),
});

/** Direitos do titular (LGPD art. 18) no condomínio. */
@Controller('lgpd')
@UseGuards(AuthGuard)
export class LgpdController {
  constructor(private readonly svc: LgpdService) {}

  @Get('requests/mine')
  @RequirePermission('lgpd.request')
  mine(@Ctx() ctx: RequestContext) {
    return this.svc.mine(ctx);
  }

  @Post('requests')
  @RequirePermission('lgpd.request')
  open(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.open(ctx, parseBody(lgpdRequestInputSchema, body));
  }

  @Get('me/export')
  @RequirePermission('lgpd.request')
  exportMine(@Ctx() ctx: RequestContext) {
    return this.svc.exportMine(ctx);
  }

  @Get('requests')
  @RequirePermission('lgpd.manage')
  list(@Ctx() ctx: RequestContext, @Query('status') status?: string) {
    return this.svc.list(ctx, status);
  }

  @Post('requests/:id/start')
  @HttpCode(204)
  @RequirePermission('lgpd.manage')
  start(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.start(ctx, id);
  }

  @Post('requests/:id/resolve')
  @HttpCode(204)
  @RequirePermission('lgpd.manage')
  resolve(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.resolve(ctx, id, parseBody(lgpdResolveSchema, body));
  }
}

/** Console de auditoria: leitura exclusiva do superadmin único; nunca delegável a admin subordinado (ADR-0022). */
@Controller('platform/audit')
@UseGuards(AuthGuard)
@PlatformAdmin()
export class PlatformAuditController {
  constructor(private readonly svc: LgpdService) {}

  @Get()
  list(@Identity() id: IdentityContext, @Query() q: Record<string, string | undefined>) {
    return this.svc.auditList(actor(id), { ...filter(q), limit: q.limit ? Number(q.limit) || 100 : 100 });
  }

  @Get('stats')
  stats() {
    return this.svc.auditStats();
  }

  @Get('export')
  @Header('content-type', 'text/csv; charset=utf-8')
  csv(@Identity() id: IdentityContext, @Query() q: Record<string, string | undefined>) {
    return this.svc.auditCsv(actor(id), filter(q));
  }

  @Post('verify')
  verify(@Identity() id: IdentityContext, @Body() body: { chain?: string } | undefined) {
    return this.svc.auditVerify(actor(id), clean(body?.chain));
  }

  @Get(':id')
  detail(@Param('id') id: string) {
    return this.svc.auditDetail(/^\d{1,18}$/.test(id) ? id : '0');
  }
}

/** Incidentes de segurança com dados pessoais (LGPD art. 48): o síndico e o administrador conduzem, com o encarregado. */
@Controller('lgpd/incidents')
@UseGuards(AuthGuard)
export class IncidentsController {
  constructor(private readonly svc: IncidentsService) {}

  @Get()
  @RequirePermission('lgpd.manage')
  list(@Ctx() ctx: RequestContext) {
    return this.svc.list(ctx);
  }

  @Post()
  @RequirePermission('lgpd.manage')
  create(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.create(ctx, parseBody(incidentInputSchema, body));
  }

  @Get(':id')
  @RequirePermission('lgpd.manage')
  get(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.get(ctx, id);
  }

  @Post(':id/assess')
  @HttpCode(204)
  @RequirePermission('lgpd.manage')
  assess(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.assess(ctx, id, parseBody(incidentAssessSchema, body));
  }

  @Post(':id/note')
  @HttpCode(204)
  @RequirePermission('lgpd.manage')
  note(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.note(ctx, id, parseBody(incidentNoteSchema, body).text);
  }

  @Post(':id/anpd')
  @HttpCode(204)
  @RequirePermission('lgpd.manage')
  anpd(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.anpdReported(ctx, id, parseBody(incidentAnpdSchema, body));
  }

  @Post(':id/subjects')
  @HttpCode(204)
  @RequirePermission('lgpd.manage')
  subjects(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.subjectsNotified(ctx, id, parseBody(incidentSubjectsSchema, body));
  }

  @Post(':id/close')
  @HttpCode(204)
  @RequirePermission('lgpd.manage')
  close(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.close(ctx, id, parseBody(incidentCloseSchema, body).reason);
  }

  @Get(':id/report')
  @RequirePermission('lgpd.manage')
  report(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.report(ctx, id);
  }
}

/** Painel do superadmin: incidentes em aberto em todos os condomínios. */
@Controller('platform/incidents')
@UseGuards(AuthGuard)
@PlatformAdmin()
@PlatformScope('incidents')
export class PlatformIncidentsController {
  constructor(private readonly svc: IncidentsService) {}

  @Get()
  overview() {
    return this.svc.platformOverview();
  }
}
