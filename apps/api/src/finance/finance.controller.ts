import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  cancelChargeSchema,
  connectAsaasSchema,
  disconnectAsaasSchema,
  financeSettingsSchema,
  manualPaymentSchema,
  periodInputSchema,
  standaloneChargeSchema,
} from '@s3c/contracts';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx } from '../tenancy/ctx.decorator';
import { RequirePermission } from '../tenancy/decorators';
import type { RequestContext } from '../tenancy/request-context';
import { FinanceService } from './finance.service';

const uuid = new ParseUUIDPipe();
const billFineSchema = z.object({ dueDate: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'Data inválida') });

/** Financeiro (M05). Gestão: finance.manage. Morador vê só as próprias cobranças (finance.read_own). */
@Controller('finance')
@UseGuards(AuthGuard)
export class FinanceController {
  constructor(private readonly svc: FinanceService) {}

  @Get('me/charges')
  @RequirePermission('finance.read_own')
  mine(@Ctx() ctx: RequestContext) {
    return this.svc.myCharges(ctx);
  }

  @Get('overview')
  @RequirePermission('finance.manage')
  overview(@Ctx() ctx: RequestContext) {
    return this.svc.overview(ctx);
  }

  @Get('settings')
  @RequirePermission('finance.manage')
  settings(@Ctx() ctx: RequestContext) {
    return this.svc.settings(ctx);
  }

  @Post('settings')
  @HttpCode(204)
  @RequirePermission('finance.manage')
  saveSettings(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.saveSettings(ctx, parseBody(financeSettingsSchema, body));
  }

  @Get('connection')
  @RequirePermission('finance.manage')
  connection(@Ctx() ctx: RequestContext) {
    return this.svc.connection(ctx);
  }

  @Post('connection')
  @RequirePermission('finance.manage')
  connect(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.connect(ctx, parseBody(connectAsaasSchema, body));
  }

  @Post('connection/disconnect')
  @HttpCode(204)
  @RequirePermission('finance.manage')
  disconnect(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.disconnect(ctx, parseBody(disconnectAsaasSchema, body).reason);
  }

  @Get('periods')
  @RequirePermission('finance.manage')
  periods(@Ctx() ctx: RequestContext) {
    return this.svc.periods(ctx);
  }

  @Post('periods')
  @RequirePermission('finance.manage')
  createPeriod(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.createPeriod(ctx, parseBody(periodInputSchema, body));
  }

  @Get('periods/:id/preview')
  @RequirePermission('finance.manage')
  preview(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.preview(ctx, id);
  }

  @Post('periods/:id/approve')
  @RequirePermission('finance.manage')
  approve(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.approve(ctx, id);
  }

  @Post('periods/:id/issue')
  @RequirePermission('finance.manage')
  issue(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.issue(ctx, id);
  }

  @Post('periods/:id/close')
  @HttpCode(204)
  @RequirePermission('finance.manage')
  close(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.closePeriod(ctx, id);
  }

  @Get('charges')
  @RequirePermission('finance.manage')
  charges(@Ctx() ctx: RequestContext, @Query('periodId') periodId?: string, @Query('status') status?: string, @Query('unitId') unitId?: string) {
    const ok = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
    return this.svc.charges(ctx, { periodId: ok(periodId), unitId: ok(unitId), status: status && /^[a-z_]{3,20}$/.test(status) ? status : undefined });
  }

  @Post('charges')
  @RequirePermission('finance.manage')
  async standalone(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    const r = await this.svc.createStandalone(ctx, parseBody(standaloneChargeSchema, body));
    await this.svc.issueStandalone(ctx, r.id).catch(() => undefined);
    return r;
  }

  @Post('charges/:id/issue')
  @HttpCode(204)
  @RequirePermission('finance.manage')
  issueOne(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.issueStandalone(ctx, id);
  }

  @Post('charges/:id/cancel')
  @HttpCode(204)
  @RequirePermission('finance.manage')
  cancel(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.cancel(ctx, id, parseBody(cancelChargeSchema, body).reason);
  }

  @Post('charges/:id/manual-payment')
  @HttpCode(204)
  @RequirePermission('finance.manage')
  manual(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.markPaidManually(ctx, id, parseBody(manualPaymentSchema, body).reason);
  }

  @Get('fines')
  @RequirePermission('finance.manage')
  fines(@Ctx() ctx: RequestContext) {
    return this.svc.pendingFines(ctx);
  }

  @Post('fines/:sanctionId/bill')
  @RequirePermission('finance.manage')
  billFine(@Ctx() ctx: RequestContext, @Param('sanctionId', uuid) id: string, @Body() body: unknown) {
    return this.svc.billFine(ctx, id, parseBody(billFineSchema, body).dueDate);
  }

  @Get('delinquency')
  @RequirePermission('finance.manage')
  delinquency(@Ctx() ctx: RequestContext) {
    return this.svc.delinquency(ctx);
  }
}

/** Webhook do Asaas: público (sem login), protegido pelo token do cabeçalho `asaas-access-token`. */
@Controller('webhooks')
export class AsaasWebhookController {
  constructor(private readonly svc: FinanceService) {}

  @Post('asaas/:tenantId')
  @HttpCode(200)
  hook(@Param('tenantId', uuid) tenantId: string, @Headers('asaas-access-token') token: string | undefined, @Body() body: unknown) {
    return this.svc.webhook(tenantId, token, body);
  }
}
