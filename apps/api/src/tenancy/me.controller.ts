import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { AuthGuard } from './auth.guard';
import { Ctx } from './ctx.decorator';
import type { RequestContext } from './request-context';

/** Exemplo de rota de negócio: lê o condomínio ativo via RLS e registra auditoria. */
@Controller('me')
@UseGuards(AuthGuard)
export class MeController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  @Get('tenant')
  async currentTenant(@Ctx() ctx: RequestContext) {
    return this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query('SELECT id, legal_name, segment, subtype, status FROM app.tenants');
      await this.audit.record(tx, ctx, { action: 'tenant.read', resource: { type: 'tenant', id: ctx.tenantId }, outcome: 'success' });
      return { tenant: rows[0] ?? null, roles: ctx.roles, units: ctx.unitIds };
    });
  }
}
