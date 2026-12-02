import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import { env } from './env';
import type { Session } from './session';

/** Cliente OIDC mínimo (Authorization Code + PKCE S256) contra o Keycloak. */

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

const endpoints = () => {
  // "auth" vai para o navegador (endereço público); os demais são chamados pelo servidor.
  const pub = `${env.oidcIssuer()}/protocol/openid-connect`;
  const internal = `${env.oidcInternalBase()}/protocol/openid-connect`;
  return { auth: `${pub}/auth`, token: `${internal}/token`, logout: `${internal}/logout`, jwks: `${internal}/certs` };
};

export const redirectUri = () => `${env.appUrl()}/api/auth/callback`;

export function authorizationUrl(p: { state: string; nonce: string; challenge: string; loginHint?: string; aal2?: boolean; fresh?: boolean }): string {
  const url = new URL(endpoints().auth);
  url.search = new URLSearchParams({
    client_id: env.oidcClientId(),
    response_type: 'code',
    scope: 'openid',
    redirect_uri: redirectUri(),
    state: p.state,
    nonce: p.nonce,
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    ui_locales: 'pt-BR',
    // Nível de garantia: aal1 = senha; aal2 = senha + TOTP (step-up do MFA, E1.2).
    acr_values: p.aal2 ? 'aal2' : 'aal1',
    // Step-up de operação sensível: pede senha e código de novo e deixa auth_time recente no token.
    ...(p.fresh ? { prompt: 'login', max_age: '0' } : {}),
    ...(p.loginHint ? { login_hint: p.loginHint } : {}),
  }).toString();
  return url.toString();
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  id_token?: string;
  expires_in: number;
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(endpoints().token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.oidcClientId(), ...body }),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`token_endpoint_${res.status}`);
  return (await res.json()) as TokenResponse;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

function toSession(t: TokenResponse): Session {
  const claims = decodeJwt(t.access_token);
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresAt: Math.floor(Date.now() / 1000) + t.expires_in,
    acr: claims.acr === 'aal2' ? 'aal2' : 'aal1',
  };
}

export async function exchangeCode(code: string, verifier: string, nonce: string): Promise<Session> {
  const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier });
  if (!t.id_token) throw new Error('id_token_ausente');
  jwks ??= createRemoteJWKSet(new URL(endpoints().jwks));
  const { payload } = await jwtVerify(t.id_token, jwks, { issuer: env.oidcIssuer(), audience: env.oidcClientId() });
  if (payload.nonce !== nonce) throw new Error('nonce_invalido');
  return toSession(t);
}

export async function refresh(refreshToken: string): Promise<Session> {
  return toSession(await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken }));
}

/** Encerra a sessão no Keycloak (revoga o refresh token). */
export async function revoke(refreshToken: string): Promise<void> {
  await fetch(endpoints().logout, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.oidcClientId(), refresh_token: refreshToken }),
    cache: 'no-store',
  }).catch(() => undefined);
}
