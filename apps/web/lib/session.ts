import { EncryptJWT, jwtDecrypt } from 'jose';
import { env } from './env';

/**
 * Sessão do BFF em cookie httpOnly cifrado (JWE dir + A256GCM).
 * Os tokens do Keycloak nunca chegam ao JavaScript do navegador.
 * Compatível com o runtime edge (middleware): só Web Crypto.
 */
export const SESSION_COOKIE = 's3c_session';
export const OIDC_TXN_COOKIE = 's3c_oidc';
export const TENANT_COOKIE = 's3c_tenant';
/** Visão de apoio do superadmin: JSON {id,name,roles} do usuário visto (somente leitura). */
export const VIEW_AS_COOKIE = 's3c_viewas';

export interface ViewAs {
  id: string;
  name: string;
  roles: string[];
}

export function parseViewAs(raw: string | undefined): ViewAs | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(decodeURIComponent(raw)) as ViewAs;
    return typeof v.id === 'string' && /^[0-9a-f-]{36}$/i.test(v.id) && typeof v.name === 'string' && Array.isArray(v.roles) ? v : null;
  } catch {
    return null;
  }
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  /** Expiração do access token, em segundos desde a época. */
  expiresAt: number;
  acr: 'aal1' | 'aal2';
}

/** Transação OIDC em andamento (entre /api/auth/login e /api/auth/callback). */
export interface OidcTransaction {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
}

let keyPromise: Promise<Uint8Array> | undefined;
async function key(): Promise<Uint8Array> {
  keyPromise ??= crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(env.sessionSecret()))
    .then((b) => new Uint8Array(b));
  return keyPromise;
}

export async function seal(payload: object, maxAgeSeconds: number): Promise<string> {
  return new EncryptJWT({ ...payload })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime(`${maxAgeSeconds}s`)
    .encrypt(await key());
}

export async function unseal<T>(token: string | undefined): Promise<T | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtDecrypt(token, await key());
    return payload as T;
  } catch {
    return null;
  }
}

/** Duração máxima do cookie de sessão: a sessão SSO do Keycloak expira antes (inatividade de 30 min). */
export const SESSION_MAX_AGE = 60 * 60 * 12;

export function cookieOptions(maxAge: number, path = '/') {
  return { httpOnly: true, secure: env.secureCookies(), sameSite: 'lax' as const, path, maxAge };
}

/** Evita open redirect: só caminhos internos. */
export function safeReturnTo(value: string | null | undefined, fallback = '/inicio'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  return value;
}
