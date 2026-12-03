import { Body, ConflictException, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { tenantOnboardingRequestSchema, type PlatformTenantListItem, type ProvisionTenantResponse } from '@s3c/contracts';
import { AuditService } from '../audit/audit.service';
import { parseBody } from '../common/validation';
import { DbService } from '../db/db.service';
import { InvitationsService } from '../invitations/invitations.service';
import { AuthGuard } from '../tenancy/auth.guard';
import { Identity } from '../tenancy/ctx.decorator';
import { PlatformAdmin, PlatformScope } from '../tenancy/decorators';
import type { IdentityContext } from '../tenancy/request-context';

/** Console da plataforma (E1.5). Exige MFA; superadmin ou admin com o escopo da rota (ADR-0022). */
@Controller('platform')
@UseGuards(AuthGuard)
@PlatformAdmin()
export class PlatformController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly invitations: InvitationsService,
  ) {}

  @Get('tenants')
  @PlatformScope('tenants.read')
  async tenants(): Promise<PlatformTenantListItem[]> {
    return this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        legal_name: string;
        cnpj: string;
        segment: string;
        subtype: string;
        status: string;
        contracted_units: number;
        created_at: Date;
      }>('SELECT id, legal_name, cnpj, segment, subtype, status, contracted_units, created_at FROM app.tenants ORDER BY created_at DESC LIMIT 500');
      return rows.map((r) => ({
        id: r.id,
        legalName: r.legal_name,
        cnpj: r.cnpj,
        segment: r.segment,
        subtype: r.subtype,
        status: r.status,
        contractedUnits: r.contracted_units,
        createdAt: r.created_at.toISOString(),
      }));
    });
  }

  /** Cadastra o contratante em teste (trial) e convida o síndico, numa única transação auditada. */
  @Post('tenants')
  @PlatformScope('tenants.provision')
  async provision(@Identity() id: IdentityContext, @Body() body: unknown): Promise<ProvisionTenantResponse> {
    const b = parseBody(tenantOnboardingRequestSchema, body);
    const cnpj = b.cnpj.replace(/\D/g, '');
    const adminId = id.platformUserId!;
    return this.db.withPlatform(async (tx) => {
      let tenantId: string;
      try {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units, address, created_by)
           VALUES ($1, $2, $3, $4, 'trial', $5, $6, $7) RETURNING id`,
          [b.segment, b.subtype, b.legalName, cnpj, b.contractedUnits, JSON.stringify({ ...b.address, cep: b.address.cep.replace(/\D/g, '') }), adminId],
        );
        tenantId = rows[0]!.id;
      } catch (err) {
        if ((err as { code?: string }).code === '23505') throw new ConflictException({ code: 'CONFLICT', message: 'Já existe um contratante com este CNPJ' });
        throw err;
      }
      const invite = await this.invitations.insertInvitation(tx, {
        tenantId,
        email: b.syndic.email,
        role: 'syndic',
        invitedBy: adminId,
        mandateEnd: b.syndic.mandateEnd,
      });
      const base = { userId: adminId, roles: ['platform_admin'] as const, ip: id.ip, userAgent: id.userAgent, sessionId: id.sessionId };
      const after = { legalName: b.legalName, cnpj, segment: b.segment, subtype: b.subtype, contractedUnits: b.contractedUnits };
      await this.audit.record(tx, { ...base, tenantId: null }, { action: 'platform.tenant.provision', resource: { type: 'tenant', id: tenantId }, outcome: 'success', diff: { after } });
      await this.audit.record(tx, { ...base, tenantId }, { action: 'tenant.provision', resource: { type: 'tenant', id: tenantId }, outcome: 'success', diff: { after } });
      await this.audit.record(tx, { ...base, tenantId }, {
        action: 'invitation.create',
        resource: { type: 'invitation', id: invite.id },
        outcome: 'success',
        diff: { after: { email: b.syndic.email, role: 'syndic', mandateEnd: b.syndic.mandateEnd } },
      });
      return { tenantId, syndicInvite: invite };
    });
  }
}
