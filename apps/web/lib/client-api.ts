'use client';

import type { ApiError } from '@s3c/contracts';

export type ClientResult<T> = { ok: true; data: T } | { ok: false; status: number; error: ApiError };

/**
 * Chamada do navegador ao BFF (/api/bff/...). O BFF acrescenta o token e o condomínio.
 * Se a API pedir MFA, redireciona para o step-up e volta para a página atual.
 */
export async function bff<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<ClientResult<T>> {
  const res = await fetch(`/api/bff/${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.ok) return { ok: true, data: (res.status === 204 ? null : await res.json()) as T };
  const error = ((await res.json().catch(() => null)) as ApiError | null) ?? { code: 'VALIDATION', message: 'Não foi possível concluir. Tente de novo.' };
  if (error.code === 'STEP_UP_REQUIRED') {
    window.location.href = `/api/auth/login?fresh=1&returnTo=${encodeURIComponent(window.location.pathname)}`;
  }
  if (error.code === 'MFA_REQUIRED') {
    window.location.href = `/api/auth/login?aal=2&returnTo=${encodeURIComponent(window.location.pathname)}`;
  }
  // Sessão local perdida: volta pelo Keycloak; com a sessão SSO viva, entra de novo sem digitar nada.
  if (res.status === 401) window.location.href = `/api/auth/login?returnTo=${encodeURIComponent(window.location.pathname)}`;
  return { ok: false, status: res.status, error };
}
