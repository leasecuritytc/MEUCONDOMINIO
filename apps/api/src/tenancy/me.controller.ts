import { Controller, ForbiddenException, Get, UseGuards } from '@nestjs/common';
import { PLATFORM_SCOPES, permissionsOf, requiresMfa, type CurrentTenantResponse, type MeResponse, type PlatformLevel, type PlatformScope } from '@s3c/contracts';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { AuthGuard } from './auth.guard';
import { Ctx, Identity } from './ctx.decorator';
import { NoTenant, RequirePermission } from './decorators';
import type { IdentityContext, MembershipRow, RequestContext } from './request-context';

@Controller('me')
@UseGuards(AuthGuard)
export class MeController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** Perfil e condomínios do usuário, para o seletor (E1.4). Não exige condomínio nem MFA. */
  @Get()
  @NoTenant()
  async me(@Identity() id: IdentityContext): Promise<MeResponse> {
    const profile = await this.db.queryWithoutTenant<{ user_id: string; display_name: string; is_platform_admin: boolean; platform_level: PlatformLevel | null; platform_scopes: string[] }>(
      'SELECT * FROM app.identity_profile($1)',
      [id.subject],
    );
    const p = profile.rows[0];
    if (!p) throw new ForbiddenException({ code: 'NO_MEMBERSHIP', message: 'Seu acesso ainda não foi liberado. Fale com a administração.' });
    const { rows } = await this.db.queryWithoutTenant<MembershipRow>('SELECT * FROM app.resolve_identity($1)', [id.subject]);
    return {
      user: {
        id: p.user_id,
        displayName: p.display_name,
        isPlatformAdmin: p.is_platform_admin,
        platformLevel: p.platform_level,
        platformScopes: (p.platform_scopes ?? []).filter((s): s is PlatformScope => (PLATFORM_SCOPES as readonly string[]).includes(s)),
      },
      authLevel: id.acr,
      memberships: rows.map((m) => ({ tenantId: m.tenant_id, tenantName: m.tenant_name, roles: m.roles, mfaRequired: requiresMfa(m.roles) })),
    };
  }

  /** Condomínio ativo, lido via RLS, com papéis e permissões efetivas. Registra auditoria. */
  @Get('tenant')
  @RequirePermission('tenant.read')
  async currentTenant(@Ctx() ctx: RequestContext): Promise<CurrentTenantResponse> {
    return this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string; legal_name: string; segment: string; subtype: string; status: string }>(
        'SELECT id, legal_name, segment, subtype, status FROM app.tenants',
      );
      await this.audit.record(tx, ctx, { action: 'tenant.read', resource: { type: 'tenant', id: ctx.tenantId }, outcome: 'success' });
      const t = rows[0];
      return {
        tenant: t ? { id: t.id, legalName: t.legal_name, segment: t.segment, subtype: t.subtype, status: t.status } : null,
        roles: ctx.roles,
        permissions: permissionsOf(ctx.roles),
        units: ctx.unitIds,
      };
    });
  }
}
