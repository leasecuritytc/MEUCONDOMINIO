/**
 * Superadmin e resolução de identidade (migração 0002, sprint S2).
 * Rodam contra um PostgreSQL real; sem as URLs de banco, são ignorados (rodam no CI).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const PLATFORM_URL = process.env.DATABASE_PLATFORM_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('superadmin e seletor de condomínio', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-6);
  const sub = { sa: `sa-${s}`, multi: `multi-${s}`, revoked: `rev-${s}`, none: `none-${s}`, sub: `adm-${s}` };
  const uid = { sa: '', sub: '' };
  const ids = { t1: '', t2: '', tCancelled: '' };
  let prevSuper: string | null = null;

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
    uid.sa = sa;
    uid.sub = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Admin subordinado') RETURNING id`, [sub.sub])).rows[0].id;
    await admin.query(`INSERT INTO app.platform_admins (user_id, level, scopes, granted_by) VALUES ($1, 'admin', '{billing,tenants.read}', $2)`, [uid.sub, sa]);
    // Superadmin único (0018): o teste assume o posto pelo procedimento oficial e devolve no fim.
    prevSuper = (await admin.query(`SELECT user_id FROM app.platform_admins WHERE level = 'superadmin' AND revoked_at IS NULL`)).rows[0]?.user_id ?? null;
    await admin.query(`SELECT app.transfer_superadmin($1, 'teste de identidade')`, [revoked]);
    await admin.query(`SELECT app.transfer_superadmin($1, 'teste de identidade')`, [sa]);
    await admin.query(
      `INSERT INTO app.memberships (tenant_id, user_id, roles, status) VALUES
       ($1, $3, '{syndic}', 'active'), ($2, $3, '{owner}', 'suspended'), ($1, $4, '{council}', 'active')`,
      [ids.t1, ids.t2, multi, sa],
    );
  });

  afterAll(async () => {
    if (prevSuper) await admin.query(`SELECT app.transfer_superadmin($1, 'fim do teste de identidade')`, [prevSuper]);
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

  it('superadmin é único: um segundo superadmin ativo é recusado pelo banco', async () => {
    await expect(admin.query(`UPDATE app.platform_admins SET level = 'superadmin', scopes = '{}' WHERE user_id = $1`, [uid.sub])).rejects.toThrow(/platform_admins_superadmin_unico/);
  });

  it('transferência deixa o anterior revogado com motivo e só um ativo', async () => {
    const r = await admin.query(`SELECT user_id, revoked_at, revoke_reason FROM app.platform_admins WHERE level = 'superadmin' AND user_id IN ($1, (SELECT id FROM app.users WHERE idp_subject = $2))`, [uid.sa, sub.revoked]);
    const byUser = new Map(r.rows.map((x) => [x.user_id, x]));
    expect(byUser.get(uid.sa).revoked_at).toBeNull();
    expect([...byUser.values()].filter((x) => x.revoked_at === null)).toHaveLength(1);
    expect([...byUser.values()].find((x) => x.user_id !== uid.sa).revoke_reason).toBe('teste de identidade');
    expect((await admin.query(`SELECT count(*)::int AS c FROM app.platform_admins WHERE level = 'superadmin' AND revoked_at IS NULL`)).rows[0].c).toBe(1);
  });

  it('admin subordinado: nível e escopos no perfil, sem acesso a condomínio algum', async () => {
    const p = await app.query('SELECT is_platform_admin, platform_level, platform_scopes FROM app.identity_profile($1)', [sub.sub]);
    expect(p.rows[0]).toEqual({ is_platform_admin: false, platform_level: 'admin', platform_scopes: ['billing', 'tenants.read'] });
    expect((await app.query('SELECT * FROM app.resolve_identity($1)', [sub.sub])).rowCount).toBe(0);
    const sa = await app.query('SELECT is_platform_admin, platform_level, platform_scopes FROM app.identity_profile($1)', [sub.sa]);
    expect(sa.rows[0]).toEqual({ is_platform_admin: true, platform_level: 'superadmin', platform_scopes: [] });
  });

  it('escopo desconhecido e superadmin com lista de escopos são recusados', async () => {
    await expect(admin.query(`UPDATE app.platform_admins SET scopes = '{audit}' WHERE user_id = $1`, [uid.sub])).rejects.toThrow(/platform_admins_escopos/);
    await expect(admin.query(`UPDATE app.platform_admins SET scopes = '{billing}' WHERE user_id = $1`, [uid.sa])).rejects.toThrow(/platform_admins_escopos/);
  });

  it('nada é apagado: excluir administrador é recusado', async () => {
    await expect(admin.query(`DELETE FROM app.platform_admins WHERE user_id = $1`, [uid.sub])).rejects.toThrow(/não são apagados/);
  });

  describe.skipIf(!PLATFORM_URL)('pela conexão da plataforma (API do superadmin)', () => {
    let platform: pg.Client;
    beforeAll(async () => {
      platform = new pg.Client({ connectionString: PLATFORM_URL });
      await platform.connect();
    });
    afterAll(async () => {
      await platform?.end();
    });

    it('gerencia admins subordinados (escopos e revogação com motivo)', async () => {
      await platform.query('BEGIN');
      try {
        await platform.query(`UPDATE app.platform_admins SET scopes = '{incidents}' WHERE user_id = $1`, [uid.sub]);
        await expect(platform.query(`UPDATE app.platform_admins SET revoked_at = now() WHERE user_id = $1`, [uid.sub])).rejects.toThrow(/platform_admins_revogacao/);
      } finally {
        await platform.query('ROLLBACK');
      }
    });

    it('não cria, não promove e não revoga o superadmin', async () => {
      for (const sql of [
        [`UPDATE app.platform_admins SET level = 'superadmin', scopes = '{}' WHERE user_id = $1`, uid.sub],
        [`UPDATE app.platform_admins SET revoked_at = now(), revoke_reason = 'tentativa indevida' WHERE user_id = $1`, uid.sa],
        [`UPDATE app.platform_admins SET level = 'admin' WHERE user_id = $1`, uid.sa],
      ] as const) {
        await expect(platform.query(sql[0], [sql[1]])).rejects.toThrow(/superadmin é único/);
      }
      const nu = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Intruso') RETURNING id`, [`intr-${s}`])).rows[0].id;
      await expect(platform.query(`INSERT INTO app.platform_admins (user_id, level) VALUES ($1, 'superadmin')`, [nu])).rejects.toThrow(/superadmin é único/);
    });

    it('não executa a transferência do superadmin', async () => {
      await expect(platform.query(`SELECT app.transfer_superadmin($1, 'tentativa indevida')`, [uid.sub])).rejects.toThrow(/permission denied/);
    });
  });
});
