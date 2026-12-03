import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { cancelInputSchema, catalogItemInputSchema, contractInputSchema, graceInputSchema, platformAsaasConfigSchema, usageEventSchema } from '@s3c/contracts';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx, Identity } from '../tenancy/ctx.decorator';
import { PlatformAdmin, RequirePermission } from '../tenancy/decorators';
import type { IdentityContext, RequestContext } from '../tenancy/request-context';
import { BillingService, type Actor } from './billing.service';

const uuid = new ParseUUIDPipe();
const cycleSchema = z.object({ cycle: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Ciclo inválido (AAAA-MM)') });
const actor = (id: IdentityContext): Actor => ({ userId: id.platformUserId!, ip: id.ip, userAgent: id.userAgent, sessionId: id.sessionId });

/** Billing da plataforma, lado SECURITY3C (M13). Só superadmin com MFA. */
@Controller('platform/billing')
@UseGuards(AuthGuard)
@PlatformAdmin()
export class PlatformBillingController {
  constructor(private readonly svc: BillingService) {}

  @Get('overview')
  overview() {
    return this.svc.overview();
  }

  @Get('asaas')
  asaas() {
    return this.svc.asaasConfig();
  }

  @Post('asaas')
  saveAsaas(@Identity() id: IdentityContext, @Body() body: unknown) {
    return this.svc.saveAsaasConfig(actor(id), parseBody(platformAsaasConfigSchema, body));
  }

  @Get('catalog')
  catalog() {
    return this.svc.catalog();
  }

  @Post('catalog')
  createItem(@Identity() id: IdentityContext, @Body() body: unknown) {
    return this.svc.createCatalogItem(actor(id), parseBody(catalogItemInputSchema, body));
  }

  @Post('catalog/:code/retire')
  @HttpCode(204)
  retireItem(@Identity() id: IdentityContext, @Param('code') code: string, @Body() body: unknown) {
    return this.svc.retireCatalogItem(actor(id), code, parseBody(cancelInputSchema, body).reason);
  }

  @Get('tenants/:tenantId/contracts')
  contracts(@Param('tenantId', uuid) tenantId: string) {
    return this.svc.contractHistory(tenantId);
  }

  @Post('tenants/:tenantId/contracts')
  newContract(@Identity() id: IdentityContext, @Param('tenantId', uuid) tenantId: string, @Body() body: unknown) {
    return this.svc.newContract(actor(id), tenantId, parseBody(contractInputSchema, body));
  }

  @Post('tenants/:tenantId/grace')
  @HttpCode(204)
  grace(@Identity() id: IdentityContext, @Param('tenantId', uuid) tenantId: string, @Body() body: unknown) {
    const b = parseBody(graceInputSchema, body);
    return this.svc.grantGrace(actor(id), tenantId, b.until, b.reason);
  }

  @Post('tenants/:tenantId/cancel')
  @HttpCode(204)
  cancel(@Identity() id: IdentityContext, @Param('tenantId', uuid) tenantId: string, @Body() body: unknown) {
    return this.svc.cancelSubscription(actor(id), tenantId, parseBody(cancelInputSchema, body).reason);
  }

  @Post('tenants/:tenantId/usage')
  @HttpCode(204)
  usage(@Param('tenantId', uuid) tenantId: string, @Body() body: unknown) {
    return this.svc.recordUsage(tenantId, parseBody(usageEventSchema, body));
  }

  @Get('invoices')
  invoices(@Query('tenantId') tenantId?: string, @Query('status') status?: string) {
    return this.svc.invoices({ tenantId: tenantId && /^[0-9a-f-]{36}$/i.test(tenantId) ? tenantId : undefined, status });
  }

  @Post('run')
  run(@Identity() id: IdentityContext, @Body() body: unknown) {
    return this.svc.runCycle(actor(id), parseBody(cycleSchema, body).cycle);
  }

  @Post('evaluate')
  evaluate(@Identity() id: IdentityContext) {
    return this.svc.evaluateAll(actor(id));
  }

  @Post('invoices/:invoiceId/issue')
  @HttpCode(204)
  issue(@Identity() id: IdentityContext, @Param('invoiceId', uuid) invoiceId: string) {
    return this.svc.issue(actor(id), invoiceId);
  }

  @Post('invoices/:invoiceId/cancel')
  @HttpCode(204)
  cancelInvoice(@Identity() id: IdentityContext, @Param('invoiceId', uuid) invoiceId: string, @Body() body: unknown) {
    return this.svc.cancelInvoice(actor(id), invoiceId, parseBody(cancelInputSchema, body).reason);
  }
}

/** Assinatura vista pelo síndico: contrato, situação e faturas do próprio condomínio. */
@Controller('subscription')
@UseGuards(AuthGuard)
export class SubscriptionController {
  constructor(private readonly svc: BillingService) {}

  @Get()
  @RequirePermission('subscription.read')
  mine(@Ctx() ctx: RequestContext) {
    return this.svc.mySubscription(ctx);
  }

  @Get('invoices')
  @RequirePermission('subscription.read')
  invoices(@Ctx() ctx: RequestContext) {
    return this.svc.myInvoices(ctx);
  }

  @Post('accept')
  @HttpCode(204)
  @RequirePermission('subscription.accept')
  accept(@Ctx() ctx: RequestContext) {
    return this.svc.acceptContract(ctx);
  }
}

/** Webhook do Asaas da SECURITY3C: público, protegido pelo token do cabeçalho. */
@Controller('webhooks')
export class PlatformAsaasWebhookController {
  constructor(private readonly svc: BillingService) {}

  @Post('asaas-plataforma')
  @HttpCode(200)
  hook(@Headers('asaas-access-token') token: string | undefined, @Body() body: unknown) {
    return this.svc.webhook(token, body);
  }
}
