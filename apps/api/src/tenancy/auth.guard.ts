import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { can, canPlatform, type Permission, type PlatformLevel, type PlatformScope, type Role } from '@s3c/contracts';
import type { Request } from 'express';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { FRESH_MFA, NO_TENANT, PLATFORM_ADMIN, PLATFORM_SCOPE, REQUIRED_PERMISSION } from './decorators';
import { acrFromClaim, decideAccess, isFreshAuth, type IdentityContext, type MembershipRow, type RequestContext } from './request-context';

declare module 'express' {
  interface Request {
    ctx?: RequestContext;
    identity?: IdentityContext;
  }
}

const MESSAGES = {
  NO_MEMBERSHIP: 'Você não tem vínculo ativo com nenhum condomínio',
  TENANT_REQUIRED: 'Selecione um condomínio',
  FORBIDDEN: 'Você não tem permissão para esta ação',
  MFA_REQUIRED: 'Confirme sua identidade com o código do aplicativo autenticador',
  STEP_UP_REQUIRED: 'Para esta operação, confirme sua identidade de novo com a senha e o código do autenticador',
} as const;

/**
 * Valida o access token do Keycloak (assinatura, emissor, audiência, expiração),
 * resolve os vínculos ativos do usuário, fixa o tenant da requisição, exige MFA
 * para papéis sensíveis e confere a permissão declarada na rota.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(
    private readonly db: DbService,
    private readonly reflector: Reflector,
  ) {}

  private keySet() {
    this.jwks ??= createRemoteJWKSet(new URL(`${config.oidcInternalBase()}/protocol/openid-connect/certs`));
    return this.jwks;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Não autenticado' });

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(header.slice(7), this.keySet(), {
        issuer: config.oidcIssuer(),
        audience: config.oidcAudience(),
      }));
    } catch {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Sessão inválida ou expirada' });
    }
    if (!payload.sub) throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Sessão inválida' });
    const acr = acrFromClaim(payload.acr);

    const targets = [context.getHandler(), context.getClass()];
    const base = {
      subject: payload.sub,
      acr,
      sessionId: typeof payload.sid === 'string' ? payload.sid : null,
      ip: req.ip ?? '',
      userAgent: req.headers['user-agent'] ?? '',
      authTime: typeof payload.auth_time === 'number' ? payload.auth_time : undefined,
    };
    if (this.reflector.getAllAndOverride<boolean>(PLATFORM_ADMIN, targets)) {
      const { rows } = await this.db.queryWithoutTenant<{ user_id: string; platform_level: PlatformLevel | null; platform_scopes: string[] }>(
        'SELECT user_id, platform_level, platform_scopes FROM app.identity_profile($1)',
        [payload.sub],
      );
      const scope = this.reflector.getAllAndOverride<PlatformScope | undefined>(PLATFORM_SCOPE, targets);
      // Sem escopo declarado, só o superadmin passa (falha fechada para rotas novas).
      if (!rows[0] || !canPlatform(rows[0].platform_level, rows[0].platform_scopes ?? [], scope)) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: MESSAGES.FORBIDDEN });
      }
      if (acr !== 'aal2') throw new ForbiddenException({ code: 'MFA_REQUIRED', message: MESSAGES.MFA_REQUIRED });
      if (this.reflector.getAllAndOverride<boolean>(FRESH_MFA, targets) && !isFreshAuth(base.authTime)) throw new ForbiddenException({ code: 'STEP_UP_REQUIRED', message: MESSAGES.STEP_UP_REQUIRED });
      req.identity = { ...base, platformUserId: rows[0].user_id, platformLevel: rows[0].platform_level ?? undefined };
      return true;
    }
    if (this.reflector.getAllAndOverride<boolean>(NO_TENANT, targets)) {
      req.identity = base;
      return true;
    }

    const { rows } = await this.db.queryWithoutTenant<MembershipRow>('SELECT * FROM app.resolve_identity($1)', [payload.sub]);
    const decision = decideAccess({
      memberships: rows,
      requestedTenantId: typeof req.headers['x-tenant-id'] === 'string' ? req.headers['x-tenant-id'] : undefined,
      acr,
      permission: this.reflector.getAllAndOverride<Permission | undefined>(REQUIRED_PERMISSION, targets),
    });
    if (!decision.ok) throw new ForbiddenException({ code: decision.code, message: MESSAGES[decision.code] });

    const m = decision.membership;
    req.ctx = {
      subject: payload.sub,
      userId: m.user_id,
      tenantId: m.tenant_id,
      roles: m.roles,
      unitIds: m.unit_ids,
      isPlatformAdmin: m.is_platform_admin,
      acr,
      sessionId: typeof payload.sid === 'string' ? payload.sid : null,
      ip: req.ip ?? '',
      userAgent: req.headers['user-agent'] ?? '',
    };

    // Visão de apoio: só o superadmin, só leitura, e com as permissões reais do usuário visto.
    const viewAs = req.headers['x-view-as'];
    if (typeof viewAs === 'string' && viewAs && m.is_platform_admin) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'A visão de apoio é somente leitura. Saia dela para agir como superadmin.' });
      }
      const target = /^[0-9a-f-]{36}$/i.test(viewAs)
        ? (await this.db.queryWithoutTenant<{ user_id: string; roles: Role[]; unit_ids: string[] }>('SELECT * FROM app.support_target($1, $2, $3)', [payload.sub, m.tenant_id, viewAs])).rows[0]
        : undefined;
      if (!target) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Esse usuário não tem vínculo ativo neste condomínio.' });
      const permission = this.reflector.getAllAndOverride<Permission | undefined>(REQUIRED_PERMISSION, targets);
      if (permission && !can(target.roles, permission)) throw new ForbiddenException({ code: 'FORBIDDEN', message: MESSAGES.FORBIDDEN });
      req.ctx = { ...req.ctx, userId: target.user_id, roles: target.roles, unitIds: target.unit_ids, isPlatformAdmin: false, supportBy: m.user_id };
    }
    return true;
  }
}
