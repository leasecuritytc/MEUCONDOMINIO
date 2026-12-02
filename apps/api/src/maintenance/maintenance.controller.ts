import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  PLAN_TEMPLATES,
  visitSchema,
  WO_ORIGINS,
  WO_STATUSES,
  acceptSchema,
  woAssignSchema,
  assignedHoldSchema,
  assignedNoteSchema,
  approveSchema,
  assetInputSchema,
  cancelSchema,
  checklistUpdateSchema,
  completeSchema,
  documentInputSchema,
  endSchema,
  maintenanceSettingsSchema,
  planInputSchema,
  quoteInputSchema,
  rejectSchema,
  scheduleSchema,
  selectQuoteSchema,
  supplierInputSchema,
  workOrderInputSchema,
} from '@s3c/contracts';
import { z } from 'zod';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx } from '../tenancy/ctx.decorator';
import { RequirePermission } from '../tenancy/decorators';
import type { RequestContext } from '../tenancy/request-context';
import { MaintenanceService } from './maintenance.service';

const uuid = new ParseUUIDPipe();
const submitSchema = z.object({ estimatedCents: z.number().int().positive().max(1_000_000_000_00).optional().nullable() });

/**
 * Manutenção (M06). Gestão: maintenance.manage (rotas fixas antes de ":id"). A lista pública de manutenções de áreas
 * comuns é aberta a qualquer membro do condomínio (tenant.read) e não traz fornecedor nem valores.
 */
@Controller('maintenance')
@UseGuards(AuthGuard)
export class MaintenanceController {
  constructor(private readonly svc: MaintenanceService) {}

  @Get('public')
  @RequirePermission('tenant.read')
  publicList(@Ctx() ctx: RequestContext) {
    return this.svc.publicList(ctx);
  }

  @Get('kpis')
  @RequirePermission('maintenance.manage')
  kpis(@Ctx() ctx: RequestContext) {
    return this.svc.kpis(ctx);
  }

  @Get('templates')
  @RequirePermission('maintenance.manage')
  templates() {
    return PLAN_TEMPLATES;
  }

  @Get('settings')
  @RequirePermission('maintenance.manage')
  settings(@Ctx() ctx: RequestContext) {
    return this.svc.settings(ctx);
  }

  @Post('settings')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  saveSettings(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.saveSettings(ctx, parseBody(maintenanceSettingsSchema, body));
  }

  // Ativos
  @Get('assets')
  @RequirePermission('maintenance.manage')
  assets(@Ctx() ctx: RequestContext) {
    return this.svc.assets(ctx);
  }
  @Post('assets')
  @RequirePermission('maintenance.manage')
  createAsset(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.createAsset(ctx, parseBody(assetInputSchema, body));
  }
  @Post('assets/:id/end')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  endAsset(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endAsset(ctx, id, parseBody(endSchema, body).reason);
  }

  // Planos
  @Get('plans')
  @RequirePermission('maintenance.manage')
  plans(@Ctx() ctx: RequestContext) {
    return this.svc.plans(ctx);
  }
  @Post('plans')
  @RequirePermission('maintenance.manage')
  createPlan(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.createPlan(ctx, parseBody(planInputSchema, body));
  }
  @Post('plans/:id/end')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  endPlan(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endPlan(ctx, id, parseBody(endSchema, body).reason);
  }

  // Fornecedores
  @Get('suppliers')
  @RequirePermission('maintenance.manage')
  suppliers(@Ctx() ctx: RequestContext) {
    return this.svc.suppliers(ctx);
  }
  @Post('suppliers')
  @RequirePermission('maintenance.manage')
  createSupplier(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.createSupplier(ctx, parseBody(supplierInputSchema, body));
  }
  @Post('suppliers/:id/end')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  endSupplier(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endSupplier(ctx, id, parseBody(endSchema, body).reason);
  }

  // Conformidade
  @Get('documents')
  @RequirePermission('maintenance.manage')
  documents(@Ctx() ctx: RequestContext) {
    return this.svc.documents(ctx);
  }
  @Post('documents')
  @RequirePermission('maintenance.manage')
  createDocument(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.createDocument(ctx, parseBody(documentInputSchema, body));
  }
  @Post('documents/:id/end')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  endDocument(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endDocument(ctx, id, parseBody(endSchema, body).reason);
  }

  // Ordens de serviço
  @Get('work-orders')
  @RequirePermission('maintenance.manage')
  list(@Ctx() ctx: RequestContext, @Query('status') status?: string, @Query('origin') origin?: string, @Query('assetId') assetId?: string) {
    return this.svc.workOrders(ctx, {
      status: WO_STATUSES.find((s) => s === status),
      origin: WO_ORIGINS.find((o) => o === origin),
      assetId: assetId && /^[0-9a-f-]{36}$/i.test(assetId) ? assetId : undefined,
    });
  }
  @Post('work-orders')
  @RequirePermission('maintenance.manage')
  create(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.create(ctx, parseBody(workOrderInputSchema, body));
  }
  @Get('work-orders/:id')
  @RequirePermission('maintenance.manage')
  detail(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.detail(ctx, id);
  }

  @Post('work-orders/:id/start-quotes')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  startQuotes(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.startQuotes(ctx, id);
  }
  @Post('work-orders/:id/quotes')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  addQuote(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.addQuote(ctx, id, parseBody(quoteInputSchema, body));
  }
  @Post('work-orders/:id/select-quote')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  selectQuote(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.selectQuote(ctx, id, parseBody(selectQuoteSchema, body).quoteId);
  }
  @Post('work-orders/:id/submit')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  submit(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.submit(ctx, id, parseBody(submitSchema, body ?? {}).estimatedCents);
  }
  @Post('work-orders/:id/back-to-quotes')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  back(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.backToQuotes(ctx, id);
  }
  @Post('work-orders/:id/approve')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  approve(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.approve(ctx, id, parseBody(approveSchema, body ?? {}));
  }
  @Post('work-orders/:id/schedule')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  schedule(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.schedule(ctx, id, parseBody(scheduleSchema, body));
  }
  @Post('work-orders/:id/start')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  start(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.start(ctx, id);
  }
  @Post('work-orders/:id/hold')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  hold(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.hold(ctx, id, parseBody(rejectSchema, body).reason);
  }
  @Post('work-orders/:id/resume')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  resume(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.resume(ctx, id);
  }
  @Post('work-orders/:id/checklist')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  checklist(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.updateChecklist(ctx, id, parseBody(checklistUpdateSchema, body).items);
  }
  @Post('work-orders/:id/complete')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  complete(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.complete(ctx, id, parseBody(completeSchema, body ?? {}).warrantyDays);
  }
  @Post('work-orders/:id/accept')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  accept(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.accept(ctx, id, parseBody(acceptSchema, body));
  }
  @Post('work-orders/:id/reject')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  reject(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.reject(ctx, id, parseBody(rejectSchema, body).reason);
  }
  @Post('work-orders/:id/cancel')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  cancel(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.cancel(ctx, id, parseBody(cancelSchema, body).reason);
  }

  // ---------- Executante (prestador ou zelador com login): só as OS atribuídas a ele ----------

  @Get('assigned')
  @RequirePermission('maintenance.assigned')
  assignedList(@Ctx() ctx: RequestContext) {
    return this.svc.assignedList(ctx);
  }
  @Get('assigned/:id')
  @RequirePermission('maintenance.assigned')
  assignedDetail(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.assignedDetail(ctx, id);
  }
  // Todas as ações abaixo aceitam o cabeçalho Idempotency-Key (uuid): o app de campo reenvia o que ficou sem sinal sem duplicar.
  @Post('assigned/:id/start')
  @HttpCode(204)
  @RequirePermission('maintenance.assigned')
  assignedStart(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Headers('idempotency-key') key?: string) {
    return this.svc.once(ctx, key, () => this.svc.assignedStart(ctx, id));
  }
  @Post('assigned/:id/hold')
  @HttpCode(204)
  @RequirePermission('maintenance.assigned')
  assignedHold(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const reason = parseBody(assignedHoldSchema, body).reason;
    return this.svc.once(ctx, key, () => this.svc.assignedHold(ctx, id, reason));
  }
  @Post('assigned/:id/resume')
  @HttpCode(204)
  @RequirePermission('maintenance.assigned')
  assignedResume(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Headers('idempotency-key') key?: string) {
    return this.svc.once(ctx, key, () => this.svc.assignedResume(ctx, id));
  }
  @Post('assigned/:id/checklist')
  @HttpCode(204)
  @RequirePermission('maintenance.assigned')
  assignedChecklist(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const items = parseBody(checklistUpdateSchema, body).items;
    return this.svc.once(ctx, key, () => this.svc.assignedChecklist(ctx, id, items));
  }
  @Post('assigned/:id/notes')
  @HttpCode(204)
  @RequirePermission('maintenance.assigned')
  assignedNote(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const note = parseBody(assignedNoteSchema, body).note;
    return this.svc.once(ctx, key, () => this.svc.assignedNote(ctx, id, note));
  }
  @Post('assigned/:id/complete')
  @HttpCode(204)
  @RequirePermission('maintenance.assigned')
  assignedComplete(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const days = parseBody(completeSchema, body ?? {}).warrantyDays;
    return this.svc.once(ctx, key, () => this.svc.assignedComplete(ctx, id, days));
  }
  @Post('assigned/:id/arrive')
  @HttpCode(204)
  @RequirePermission('maintenance.assigned')
  assignedArrive(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const at = parseBody(visitSchema, body ?? {}).at;
    return this.svc.once(ctx, key, () => this.svc.assignedArrive(ctx, id, at));
  }
  @Post('assigned/:id/leave')
  @HttpCode(204)
  @RequirePermission('maintenance.assigned')
  assignedLeave(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown, @Headers('idempotency-key') key?: string) {
    const at = parseBody(visitSchema, body ?? {}).at;
    return this.svc.once(ctx, key, () => this.svc.assignedLeave(ctx, id, at));
  }

  // ---------- Gestão: atribuir ----------

  @Get('work-orders/:id/assignees')
  @RequirePermission('maintenance.manage')
  assignees(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.assigneeOptions(ctx, id);
  }
  @Post('work-orders/:id/assign')
  @HttpCode(204)
  @RequirePermission('maintenance.manage')
  assign(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.assign(ctx, id, parseBody(woAssignSchema, body).userId);
  }
}
