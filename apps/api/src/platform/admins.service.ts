import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { CreatePlatformAdminResponse, PlatformAdminInput, PlatformAdminView, PlatformLevel, PlatformScope } from '@s3c/contracts';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { KeycloakAdminService } from '../identity/keycloak-admin.service';

export interface PlatformActor {
  userId: string;
  ip: string;
  userAgent: string;
  sessionId: string | null;
}

interface AdminRow {
  user_id: string;
  display_name: string;
  email: string;
  level: PlatformLevel;
  scopes: PlatformScope[];
  granted_at: Date;
  granted_by_name: string | null;
  revoked_at: Date | null;
  revoke_reason: string | null;
}

const NOT_FOUND = () => new NotFoundException({ code: 'NOT_FOUND', message: 'Administrador não encontrado' });

/** Senha provisória: 16 caracteres aleatórios (política do realm: mín. 10, diferente do e-mail). */
export const temporaryPassword = () => randomBytes(12).toString('base64url');

/**
 * Admins subordinados da plataforma (ADR-0022). Só o superadmin único chega aqui.
 * O superadmin em si nunca é criado, alterado ou revogado pela API: o banco recusa (gatilho).
 */
@Injectable()
export class PlatformAdminsService {
  private readonly log = new Logger(PlatformAdminsService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly kc: KeycloakAdminService,
  ) {}

  private record(tx: pg.PoolClient, a: PlatformActor, action: string, userId: string, diff?: { before?: Record<string, unknown>; after?: Record<string, unknown> }) {
    return this.audit.record(tx, { tenantId: null, userId: a.userId, roles: ['platform_admin'], ip: a.ip, userAgent: a.userAgent, sessionId: a.sessionId }, { action, resource: { type: 'platform_admin', id: userId }, outcome: 'success', diff });
  }

  async list(): Promise<PlatformAdminView[]> {
    return this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query<AdminRow>(
        `SELECT a.user_id, u.display_name, u.email, a.level, a.scopes, a.granted_at, g.display_name AS granted_by_name, a.revoked_at, a.revoke_reason
         FROM app.platform_admins a JOIN app.users u ON u.id = a.user_id LEFT JOIN app.users g ON g.id = a.granted_by
         ORDER BY (a.level = 'superadmin' AND a.revoked_at IS NULL) DESC, a.revoked_at IS NOT NULL, u.display_name`,
      );
      return rows.map((r) => ({
        userId: r.user_id,
        displayName: r.display_name,
        email: r.email,
        level: r.level,
        scopes: r.scopes,
        grantedAt: r.granted_at.toISOString(),
        grantedByName: r.granted_by_name,
        revokedAt: r.revoked_at?.toISOString() ?? null,
        revokeReason: r.revoke_reason,
      }));
    });
  }

  /** Concede acesso a quem já tem conta na plataforma, sem tocar no Keycloak. Devolve null se o e-mail não tem conta. */
  private async grantExisting(a: PlatformActor, input: PlatformAdminInput): Promise<string | null> {
    return this.db.withPlatform(async (tx) => {
      const u = await tx.query<{ id: string; level: PlatformLevel | null; revoked_at: Date | null }>(
        `SELECT u.id, a.level, a.revoked_at FROM app.users u LEFT JOIN app.platform_admins a ON a.user_id = u.id WHERE u.email = $1 FOR UPDATE OF u`,
        [input.email],
      );
      const row = u.rows[0];
      if (!row) return null;
      if (row.level && !row.revoked_at) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: row.level === 'superadmin' ? 'Este e-mail é do superadmin.' : 'Esta pessoa já é admin. Altere os acessos na lista.',
        });
      }
      if (row.level === 'superadmin') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Um superadmin anterior não volta pela aplicação.' });
      if (row.level) {
        await tx.query(
          `UPDATE app.platform_admins SET scopes = $2, revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL, granted_at = now(), granted_by = $3 WHERE user_id = $1`,
          [row.id, input.scopes, a.userId],
        );
      } else {
        await tx.query(`INSERT INTO app.platform_admins (user_id, level, scopes, granted_by) VALUES ($1, 'admin', $2, $3)`, [row.id, input.scopes, a.userId]);
      }
      await this.record(tx, a, 'platform.admin.grant', row.id, { after: { email: input.email, level: 'admin', scopes: input.scopes, existingAccount: true } });
      return row.id;
    });
  }

  async create(a: PlatformActor, input: PlatformAdminInput): Promise<CreatePlatformAdminResponse> {
    const existing = await this.grantExisting(a, input);
    if (existing) return { userId: existing, temporaryPassword: null };

    if (await this.kc.findUserId({ email: input.email })) {
      throw new ConflictException({ code: 'CONFLICT', message: 'Já existe um login com este e-mail fora da plataforma. Use outro e-mail.' });
    }
    const password = temporaryPassword();
    const subject = await this.kc.createUserWithTemporaryPassword({ email: input.email, displayName: input.displayName, password });
    try {
      const userId = await this.db.withPlatform(async (tx) => {
        const { rows } = await tx.query<{ id: string }>(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $2, $3) RETURNING id`, [subject, input.email, input.displayName]);
        const id = rows[0]!.id;
        await tx.query(`INSERT INTO app.platform_admins (user_id, level, scopes, granted_by) VALUES ($1, 'admin', $2, $3)`, [id, input.scopes, a.userId]);
        // A senha provisória nunca entra na auditoria nem em log.
        await this.record(tx, a, 'platform.admin.grant', id, { after: { email: input.email, level: 'admin', scopes: input.scopes, existingAccount: false } });
        return id;
      });
      return { userId, temporaryPassword: password };
    } catch (err) {
      await this.kc.deleteUser(subject).catch(() => undefined);
      throw err;
    }
  }

  async changeScopes(a: PlatformActor, userId: string, scopes: PlatformScope[]): Promise<void> {
    await this.db.withPlatform(async (tx) => {
      const before = await tx.query<{ scopes: PlatformScope[]; level: PlatformLevel }>(
        `SELECT scopes, level FROM app.platform_admins WHERE user_id = $1 AND revoked_at IS NULL FOR UPDATE`,
        [userId],
      );
      const row = before.rows[0];
      if (!row) throw NOT_FOUND();
      if (row.level !== 'admin') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'O superadmin tem acesso a tudo e não muda por aqui.' });
      await tx.query(`UPDATE app.platform_admins SET scopes = $2 WHERE user_id = $1`, [userId, scopes]);
      await this.record(tx, a, 'platform.admin.scopes', userId, { before: { scopes: row.scopes }, after: { scopes } });
    });
  }

  async revoke(a: PlatformActor, userId: string, reason: string): Promise<void> {
    if (userId === a.userId) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'O superadmin não revoga o próprio acesso.' });
    const subject = await this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query<{ level: PlatformLevel; idp_subject: string }>(
        `SELECT a.level, u.idp_subject FROM app.platform_admins a JOIN app.users u ON u.id = a.user_id WHERE a.user_id = $1 AND a.revoked_at IS NULL FOR UPDATE OF a`,
        [userId],
      );
      const row = rows[0];
      if (!row) throw NOT_FOUND();
      if (row.level !== 'admin') throw new ForbiddenException({ code: 'FORBIDDEN', message: 'O superadmin não é revogado pela aplicação.' });
      await tx.query(`UPDATE app.platform_admins SET revoked_at = now(), revoked_by = $2, revoke_reason = $3 WHERE user_id = $1`, [userId, a.userId, reason]);
      await this.record(tx, a, 'platform.admin.revoke', userId, { after: { reason } });
      return row.idp_subject;
    });
    // Derruba as sessões abertas do admin revogado (melhor esforço: o guard já nega na próxima requisição).
    try {
      for (const s of await this.kc.listSessions(subject)) await this.kc.deleteSession(s.id);
    } catch (err) {
      this.log.warn(`não foi possível encerrar as sessões do admin revogado: ${(err as Error).message}`);
    }
  }
}
