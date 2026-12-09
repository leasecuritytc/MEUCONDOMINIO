import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx } from '../tenancy/ctx.decorator';
import { RequirePermission } from '../tenancy/decorators';
import type { RequestContext } from '../tenancy/request-context';

const StartBody = z.object({ userId: z.string().uuid() });

interface TargetRow {
  user_id: string;
  display_name: string;
  roles: string[];
  unit_ids: string[];
}

/**
 * Visão de apoio (somente leitura): o superadmin escolhe um usuário do condomínio e passa a ver o sistema
 * como ele, para entender um problema. A permissão `audit.read` é só do superadmin. Início e fim ficam na auditoria.
 */
@Controller('support')
@UseGuards(AuthGuard)
export class SupportController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  private async subjectOf(ctx: RequestContext): Promise<string> {
    if (ctx.supportBy) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Saia da visão de apoio primeiro.' });
    const { rows } = await this.db.queryWithoutTenant<{ idp_subject: string }>('SELECT idp_subject FROM app.users WHERE id = $1', [ctx.userId]);
    if (!rows[0]) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Sem permissão' });
    return rows[0].idp_subject;
  }

  @Get('users')
  @RequirePermission('audit.read')
  async users(@Ctx() ctx: RequestContext) {
    const subject = await this.subjectOf(ctx);
    const { rows } = await this.db.queryWithoutTenant<TargetRow>('SELECT * FROM app.support_users($1, $2)', [subject, ctx.tenantId]);
    return { users: rows.map((r) => ({ id: r.user_id, displayName: r.display_name, roles: r.roles, units: r.unit_ids.length })) };
  }

  @Post('start')
  @HttpCode(200)
  @RequirePermission('audit.read')
  async start(@Ctx() ctx: RequestContext, @Body() raw: unknown) {
    const { userId } = StartBody.parse(raw);
    const subject = await this.subjectOf(ctx);
    const { rows } = await this.db.queryWithoutTenant<TargetRow>('SELECT * FROM app.support_target($1, $2, $3)', [subject, ctx.tenantId, userId]);
    const t = rows[0];
    if (!t) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Usuário sem vínculo ativo neste condomínio' });
    await this.db.withTenant(ctx, (tx) => this.audit.record(tx, ctx, { action: 'support.view_start', resource: { type: 'user', id: t.user_id }, outcome: 'success', diff: { after: { roles: t.roles } } }));
    return { id: t.user_id, displayName: t.display_name, roles: t.roles };
  }

  @Post('end')
  @HttpCode(200)
  @RequirePermission('audit.read')
  async end(@Ctx() ctx: RequestContext, @Body() raw: unknown) {
    const { userId } = StartBody.parse(raw);
    await this.db.withTenant(ctx, (tx) => this.audit.record(tx, ctx, { action: 'support.view_end', resource: { type: 'user', id: userId }, outcome: 'success' }));
    return { ok: true };
  }
}
