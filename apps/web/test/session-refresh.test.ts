import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Session } from '../lib/session';

beforeAll(() => {
  process.env.SESSION_SECRET = 'x'.repeat(40);
  process.env.OIDC_ISSUER = 'http://kc.invalid/realms/s3c';
});

const base = (over: Partial<Session> = {}): Session => ({ accessToken: 'a0', refreshToken: 'r0', expiresAt: 1_000, acr: 'aal2', ...over });

describe('renovação da sessão sem relogin', () => {
  it('token com folga não renova', async () => {
    const { ensureFreshSession } = await import('../lib/session-refresh');
    const doRefresh = vi.fn();
    const r = await ensureFreshSession(base({ expiresAt: 1_000 }), 500, doRefresh);
    expect(r.kind).toBe('valid');
    expect(doRefresh).not.toHaveBeenCalled();
  });

  it('requisições simultâneas com o mesmo refresh token renovam uma vez só', async () => {
    const { ensureFreshSession } = await import('../lib/session-refresh');
    const doRefresh = vi.fn(async () => base({ accessToken: 'a1', refreshToken: 'r1', expiresAt: 2_000 }));
    const s = base({ refreshToken: 'r-simultaneo', expiresAt: 990 });
    const results = await Promise.all([1, 2, 3, 4].map(() => ensureFreshSession(s, 1_000, doRefresh)));
    expect(doRefresh).toHaveBeenCalledTimes(1);
    for (const r of results) {
      expect(r.kind).toBe('renewed');
      expect(r.session.accessToken).toBe('a1');
      expect(r.session.acr).toBe('aal2');
    }
  });

  it('quem chega logo depois com o refresh token antigo reaproveita a renovação', async () => {
    const { ensureFreshSession } = await import('../lib/session-refresh');
    const doRefresh = vi.fn(async () => base({ accessToken: 'a2', refreshToken: 'r2', expiresAt: 2_000 }));
    const s = base({ refreshToken: 'r-atrasado', expiresAt: 990 });
    await ensureFreshSession(s, 1_000, doRefresh);
    const late = await ensureFreshSession(s, 1_001, async () => {
      throw new Error('invalid_grant');
    });
    expect(late.kind).toBe('renewed');
    expect(late.session.accessToken).toBe('a2');
  });

  it('falha na renovação com access token ainda válido não derruba a sessão', async () => {
    const { ensureFreshSession } = await import('../lib/session-refresh');
    const r = await ensureFreshSession(base({ refreshToken: 'r-falha', expiresAt: 1_060 }), 1_000, async () => {
      throw new Error('invalid_grant');
    });
    expect(r.kind).toBe('valid');
  });

  it('falha com token expirado pede nova entrada, e a falha não fica em cache', async () => {
    const { ensureFreshSession } = await import('../lib/session-refresh');
    const s = base({ refreshToken: 'r-expirado', expiresAt: 900 });
    const r = await ensureFreshSession(s, 1_000, async () => {
      throw new Error('invalid_grant');
    });
    expect(r.kind).toBe('expired');
    const again = await ensureFreshSession(s, 1_001, async () => base({ accessToken: 'a3', expiresAt: 2_000 }));
    expect(again.kind).toBe('renewed');
  });

  it('volta silenciosa mantém o nível aal2 e só aceita caminho interno no login', async () => {
    const { silentLoginPath } = await import('../lib/session-refresh');
    expect(silentLoginPath('/superadmin?x=1', 'aal2')).toBe('/api/auth/login?returnTo=%2Fsuperadmin%3Fx%3D1&aal=2');
    expect(silentLoginPath('/inicio', 'aal1')).toBe('/api/auth/login?returnTo=%2Finicio');
  });
});
