import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { config } from '../config';

export interface KcSession {
  id: string;
  userId: string;
  ipAddress: string;
  start: number;
  lastAccess: number;
}

export class KeycloakError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(`keycloak_${status}`);
  }
}

/**
 * Cliente da API de administração do Keycloak, com conta de serviço própria (s3c-api-admin)
 * restrita a gerenciar usuários do realm. Nunca registra senhas em log.
 */
@Injectable()
export class KeycloakAdminService {
  private readonly log = new Logger(KeycloakAdminService.name);
  private token?: { value: string; expiresAt: number };

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 15_000) return this.token.value;
    const res = await fetch(`${config.oidcInternalBase()}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: config.keycloakAdminClientId(),
        client_secret: config.keycloakAdminClientSecret(),
      }),
    });
    if (!res.ok) {
      this.log.error(`falha ao obter token de serviço: ${res.status}`);
      throw new ServiceUnavailableException({ code: 'VALIDATION', message: 'Serviço de identidade indisponível' });
    }
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
    return body.access_token;
  }

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    const res = await fetch(`${config.keycloakAdminBase()}${path}`, {
      method,
      headers: { authorization: `Bearer ${await this.accessToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok && res.status !== 404) {
      const detail = await res.text().catch(() => '');
      throw new KeycloakError(res.status, detail);
    }
    return res;
  }

  async findUserId(query: { email?: string; username?: string }): Promise<string | null> {
    const q = new URLSearchParams({ exact: 'true', ...(query.email ? { email: query.email } : {}), ...(query.username ? { username: query.username } : {}) });
    const res = await this.call('GET', `/users?${q}`);
    const list = (await res.json()) as Array<{ id: string }>;
    return list[0]?.id ?? null;
  }

  /** Cria o usuário com senha definitiva e devolve o id (que é o "sub" dos tokens). */
  async createUser(input: { username: string; email: string; displayName: string; password: string; requireTotp: boolean }): Promise<string> {
    const res = await this.call('POST', '/users', {
      username: input.username,
      email: input.email,
      emailVerified: true, // o link do convite comprovou o e-mail
      enabled: true,
      firstName: input.displayName,
      credentials: [{ type: 'password', value: input.password, temporary: false }],
      requiredActions: input.requireTotp ? ['CONFIGURE_TOTP'] : [],
    });
    const location = res.headers.get('location');
    const id = location?.split('/').pop();
    if (!id) throw new KeycloakError(500, 'location_ausente');
    return id;
  }

  /**
   * Conta criada pelo superadmin para um admin subordinado (ADR-0022): senha provisória, e no
   * primeiro login o Keycloak obriga a trocar a senha e cadastrar o autenticador (MFA).
   */
  async createUserWithTemporaryPassword(input: { email: string; displayName: string; password: string }): Promise<string> {
    const res = await this.call('POST', '/users', {
      username: input.email,
      email: input.email,
      emailVerified: false,
      enabled: true,
      firstName: input.displayName,
      credentials: [{ type: 'password', value: input.password, temporary: true }],
      requiredActions: ['UPDATE_PASSWORD', 'CONFIGURE_TOTP'],
    });
    const id = res.headers.get('location')?.split('/').pop();
    if (!id) throw new KeycloakError(500, 'location_ausente');
    return id;
  }

  async deleteUser(userId: string): Promise<void> {
    await this.call('DELETE', `/users/${encodeURIComponent(userId)}`);
  }

  async listSessions(userId: string): Promise<KcSession[]> {
    const res = await this.call('GET', `/users/${encodeURIComponent(userId)}/sessions`);
    return res.status === 404 ? [] : ((await res.json()) as KcSession[]);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.call('DELETE', `/sessions/${encodeURIComponent(sessionId)}`);
  }
}
