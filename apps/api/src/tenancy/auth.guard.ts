import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { selectTenant, type MembershipRow, type RequestContext } from './request-context';

declare module 'express' {
  interface Request {
    ctx?: RequestContext;
  }
}

/**
 * Valida o access token do Keycloak (assinatura, emissor, audiência, expiração),
 * resolve os vínculos ativos do usuário e fixa o tenant da requisição.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly db: DbService) {}

  private keySet() {
    this.jwks ??= createRemoteJWKSet(new URL(`${config.oidcIssuer()}/protocol/openid-connect/certs`));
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

    const { rows } = await this.db.queryWithoutTenant<MembershipRow>('SELECT * FROM app.resolve_identity($1)', [payload.sub]);
    const requested = typeof req.headers['x-tenant-id'] === 'string' ? req.headers['x-tenant-id'] : undefined;
    const selection = selectTenant(rows, requested);
    if (!selection.ok) throw new ForbiddenException({ code: 'FORBIDDEN', message: selection.reason });

    req.ctx = {
      userId: selection.membership.user_id,
      tenantId: selection.membership.tenant_id,
      roles: selection.membership.roles,
      unitIds: selection.membership.unit_ids,
      acr: payload.acr === 'aal2' ? 'aal2' : 'aal1',
      sessionId: typeof payload.sid === 'string' ? payload.sid : null,
      ip: req.ip ?? '',
      userAgent: req.headers['user-agent'] ?? '',
    };
    return true;
  }
}
