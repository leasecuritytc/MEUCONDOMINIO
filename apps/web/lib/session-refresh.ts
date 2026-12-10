import { refresh } from './oidc';
import { SESSION_COOKIE, SESSION_MAX_AGE, cookieOptions, seal, unseal, type Session } from './session';

/**
 * Renovação do access token compartilhada pelo middleware (páginas) e pelo BFF (chamadas do navegador).
 *
 * O refresh token do Keycloak é rotativo e de uso único (revokeRefreshToken, maxReuse 0). Quando a
 * página dispara várias requisições ao mesmo tempo (RSC, prefetch, BFF), todas chegam com o mesmo
 * refresh token: só a primeira renova, as demais recebiam invalid_grant e a sessão era apagada, o que
 * jogava o usuário de volta ao login. Aqui:
 * - requisições simultâneas com o mesmo refresh token aguardam a mesma renovação (single-flight) e o
 *   resultado fica guardado por alguns segundos para as que chegarem logo depois;
 * - renova com folga antes de expirar e, se a renovação falhar enquanto o access token ainda vale,
 *   segue com ele em vez de derrubar a sessão (a resposta da requisição vencedora traz o cookie novo).
 */

/** Renova quando faltar menos que isto para o access token expirar (s). */
export const REFRESH_WINDOW_S = 120;
/** Por quanto tempo o resultado de uma renovação é reaproveitado por quem trouxe o refresh token antigo (ms). */
const RESULT_TTL_MS = 30_000;

const inflight = new Map<string, { promise: Promise<Session>; at: number }>();

function sweep(now: number) {
  for (const [k, v] of inflight) if (now - v.at > RESULT_TTL_MS) inflight.delete(k);
}

/** Renova uma vez por refresh token, mesmo com várias requisições simultâneas. */
export function refreshOnce(refreshToken: string, doRefresh: (rt: string) => Promise<Session> = refresh): Promise<Session> {
  const now = Date.now();
  sweep(now);
  const hit = inflight.get(refreshToken);
  if (hit) return hit.promise;
  const promise = doRefresh(refreshToken).then(
    (s) => s,
    (e: unknown) => {
      inflight.delete(refreshToken); // falha não fica em cache: a próxima tentativa pode dar certo
      throw e;
    },
  );
  inflight.set(refreshToken, { promise, at: now });
  return promise;
}

export type FreshResult =
  /** Token ainda bom: nada a gravar. */
  | { kind: 'valid'; session: Session }
  /** Renovado: gravar `sealed` no cookie e usar `session` nesta requisição. */
  | { kind: 'renewed'; session: Session; sealed: string }
  /** Não renovou e o token já expirou: precisa entrar de novo (de preferência pelo SSO silencioso). */
  | { kind: 'expired'; session: Session };

export async function ensureFreshSession(
  session: Session,
  nowS = Math.floor(Date.now() / 1000),
  doRefresh?: (rt: string) => Promise<Session>,
): Promise<FreshResult> {
  if (session.expiresAt - REFRESH_WINDOW_S > nowS) return { kind: 'valid', session };
  try {
    const renewed = await refreshOnce(session.refreshToken, doRefresh);
    // O refresh do Keycloak preserva o acr (aal2) obtido no login.
    return { kind: 'renewed', session: renewed, sealed: await seal(renewed, SESSION_MAX_AGE) };
  } catch {
    if (session.expiresAt - 5 > nowS) return { kind: 'valid', session };
    return { kind: 'expired', session };
  }
}

/**
 * Entrada de novo pelo Keycloak sem passar pela tela de login: se a sessão SSO ainda existir,
 * o Keycloak devolve o usuário direto, sem pedir senha nem código.
 */
export function silentLoginPath(returnTo: string, acr: Session['acr'] | undefined): string {
  const q = new URLSearchParams({ returnTo });
  if (acr === 'aal2') q.set('aal', '2');
  return `/api/auth/login?${q.toString()}`;
}

/** Sessão para rotas /api do web (que não passam pelo middleware), já renovada se preciso. */
export interface RouteSession {
  session: Session;
  /** Grava na resposta o cookie renovado, quando houve renovação. */
  finish<R extends { cookies: { set(name: string, value: string, opts: ReturnType<typeof cookieOptions>): unknown } }>(res: R): R;
}

export async function routeSession(sealedCookie: string | undefined): Promise<RouteSession | null> {
  const current = await unseal<Session>(sealedCookie);
  if (!current) return null;
  const fresh = await ensureFreshSession(current);
  if (fresh.kind === 'expired') return null;
  const sealed = fresh.kind === 'renewed' ? fresh.sealed : undefined;
  return {
    session: fresh.session,
    finish(res) {
      if (sealed) res.cookies.set(SESSION_COOKIE, sealed, cookieOptions(SESSION_MAX_AGE));
      return res;
    },
  };
}
