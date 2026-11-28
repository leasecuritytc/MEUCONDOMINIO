/**
 * Superadmin e resolução de identidade (migração 0002, sprint S2).
 * Rodam contra um PostgreSQL real; sem as URLs de banco, são ignorados (rodam no CI).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('superadmin e seletor de condomínio', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-6);
  const sub = { sa: `sa-${s}`, multi: `multi-${s}`, revoked: `rev-${s}`, none: `none-${s}` };
  const ids = { t1: '', t2: '', tCancelled: '' };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Alfa ' || $1, '77111111' || $1, 'active', 10),
       ('condominium','vertical','Beta ' || $1, '77222222' || $1, 'trial', 10),
       ('condominium','vertical','Cancelado ' || $1, '77333333' || $1, 'cancelled', 10)
       RETURNING id`,
      [s],
    );
    [ids.t1, ids.t2, ids.tCancelled] = t.rows.map((r) => r.id);
    const u = await admin.query(
      `INSERT INTO app.users (idp_subject, email, display_name) VALUES
       ($1, $1 || '@x.com', 'Superadmin'), ($2, $2 || '@x.com', 'Multi'), ($3, $3 || '@x.com', 'Revogado')
       RETURNING id`,
      [sub.sa, sub.multi, sub.revoked],
    );
    const [sa, multi, revoked] = u.rows.map((r) => r.id);
    await admin.query(`INSERT INTO app.platform_admins (user_id) VALUES ($1), ($2)`, [sa, revoked]);
    await admin.query(`UPDATE app.platform_admins SET revoked_at = now() WHERE user_id = $1`, [revoked]);
    await admin.query(
      `INSERT INTO app.memberships (tenant_id, user_id, roles, status) VALUES
       ($1, $3, '{syndic}', 'active'), ($2, $3, '{owner}', 'suspended'), ($1, $4, '{council}', 'active')`,
      [ids.t1, ids.t2, multi, sa],
    );
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('a API não enxerga a tabela de superadmins', async () => {
    await expect(app.query('SELECT * FROM app.platform_admins')).rejects.toThrow(/permission denied/);
  });

  it('usuário comum recebe só vínculos ativos', async () => {
    const r = await app.query('SELECT tenant_id, roles, is_platform_admin FROM app.resolve_identity($1)', [sub.multi]);
    expect(r.rows).toEqual([{ tenant_id: ids.t1, roles: ['syndic'], is_platform_admin: false }]);
  });

  it('superadmin recebe todos os condomínios não cancelados, somando seus papéis locais', async () => {
    const r = await app.query('SELECT tenant_id, roles FROM app.resolve_identity($1)', [sub.sa]);
    const byTenant = new Map(r.rows.map((x) => [x.tenant_id, x.roles]));
    expect(byTenant.get(ids.t1)).toEqual(['council', 'platform_admin']);
    expect(byTenant.get(ids.t2)).toEqual(['platform_admin']);
    expect(byTenant.has(ids.tCancelled)).toBe(false);
  });

  it('superadmin revogado não tem acesso a nada', async () => {
    const p = await app.query('SELECT is_platform_admin FROM app.identity_profile($1)', [sub.revoked]);
    expect(p.rows[0].is_platform_admin).toBe(false);
    const r = await app.query('SELECT * FROM app.resolve_identity($1)', [sub.revoked]);
    expect(r.rowCount).toBe(0);
  });

  it('identidade desconhecida não devolve nada', async () => {
    expect((await app.query('SELECT * FROM app.identity_profile($1)', [sub.none])).rowCount).toBe(0);
    expect((await app.query('SELECT * FROM app.resolve_identity($1)', [sub.none])).rowCount).toBe(0);
  });
});
