import { Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import type { UserSession } from '@s3c/contracts';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { AuthGuard } from '../tenancy/auth.guard';
import { Identity } from '../tenancy/ctx.decorator';
import { NoTenant } from '../tenancy/decorators';
import type { IdentityContext } from '../tenancy/request-context';
import { KeycloakAdminService } from './keycloak-admin.service';

/** Sessões e dispositivos do próprio usuário (E1.6). O "sub" do token é o id do usuário no Keycloak. */
@Controller('me/sessions')
@UseGuards(AuthGuard)
@NoTenant()
export class SessionsController {
  constructor(
    private readonly kc: KeycloakAdminService,
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Identity() id: IdentityContext): Promise<UserSession[]> {
    const sessions = await this.kc.listSessions(id.subject);
    return sessions
      .map((s) => ({
        id: s.id,
        ipAddress: s.ipAddress,
        startedAt: new Date(s.start).toISOString(),
        lastAccessAt: new Date(s.lastAccess).toISOString(),
        current: s.id === id.sessionId,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current) || b.lastAccessAt.localeCompare(a.lastAccessAt));
  }

  @Delete(':sessionId')
  @HttpCode(204)
  async end(@Identity() id: IdentityContext, @Param('sessionId') sessionId: string): Promise<void> {
    const mine = await this.kc.listSessions(id.subject);
    if (!mine.some((s) => s.id === sessionId)) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Sessão não encontrada' });
    await this.kc.deleteSession(sessionId);
    await this.log(id, 'session.end', sessionId);
  }

  /** Encerra todas as outras sessões, mantendo a atual. */
  @Post('end-others')
  @HttpCode(204)
  async endOthers(@Identity() id: IdentityContext): Promise<void> {
    const others = (await this.kc.listSessions(id.subject)).filter((s) => s.id !== id.sessionId);
    for (const s of others) await this.kc.deleteSession(s.id);
    await this.log(id, 'session.end_others', null, { ended: others.length });
  }

  private async log(id: IdentityContext, action: string, sessionId: string | null, after?: Record<string, unknown>) {
    const profile = await this.db.queryWithoutTenant<{ user_id: string }>('SELECT user_id FROM app.identity_profile($1)', [id.subject]);
    await this.audit.record(
      this.db.rawPool(),
      { tenantId: null, userId: profile.rows[0]?.user_id ?? null, roles: [], ip: id.ip, userAgent: id.userAgent, sessionId: id.sessionId },
      { action, resource: { type: 'session', id: sessionId }, outcome: 'success', diff: after ? { after } : undefined },
    );
  }
}
