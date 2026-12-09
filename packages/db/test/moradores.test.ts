/**
 * Link de cadastro dos moradores (migração 0021): links e cadastros isolados por condomínio,
 * chaves compostas impedem apontar unidade de outro condomínio, o token só abre o link certo e
 * só é utilizável com o recurso liberado, no prazo e sem revogação. Sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const h = (v: string) => createHash('sha256').update(v).digest('hex');

describe.skipIf(!APP_URL || !ADMIN_URL)('link de cadastro dos moradores', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7) + Math.floor(Math.random() * 100);
  const ids = { tA: '', tB: '', u: '', unitA: '', unitB: '', linkA: '', linkB: '', regB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }

  const link = (tenantId: string, token: string, days = 30) =>
    admin.query(
      `INSERT INTO app.resident_links (tenant_id, token_hash, label, expires_at) VALUES ($1, $2, 'Geral', now() + make_interval(days => $3)) RETURNING id`,
      [tenantId, h(token), days],
    );

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units, resident_signup_enabled_at) VALUES
       ('condominium','vertical','Moradores A', lpad($1, 14, '5'), 'active', 10, now()),
       ('condominium','vertical','Moradores B', lpad($1, 14, '6'), 'active', 10, NULL) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (
      await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Síndico') RETURNING id`, [`mor-${s}`])
    ).rows[0].id;
    ids.unitA = (await admin.query(`INSERT INTO app.units (tenant_id, code, kind) VALUES ($1, '101', 'apartment') RETURNING id`, [ids.tA])).rows[0].id;
    ids.unitB = (await admin.query(`INSERT INTO app.units (tenant_id, code, kind) VALUES ($1, '101', 'apartment') RETURNING id`, [ids.tB])).rows[0].id;
    ids.linkA = (await link(ids.tA, `tok-a-${s}`)).rows[0].id;
    ids.linkB = (await link(ids.tB, `tok-b-${s}`)).rows[0].id;
    ids.regB = (
      await admin.query(
        `INSERT INTO app.resident_registrations (tenant_id, link_id, unit_id, data, privacy_version) VALUES ($1, $2, $3, '{"people":[]}', '1.0.0') RETURNING id`,
        [ids.tB, ids.linkB, ids.unitB],
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('A não vê nem altera links e cadastros de B', async () => {
    await asTenant(ids.tA, async () => {
      expect((await app.query('SELECT id FROM app.resident_links WHERE id = $1', [ids.linkB])).rowCount).toBe(0);
      expect((await app.query('SELECT id FROM app.resident_registrations WHERE id = $1', [ids.regB])).rowCount).toBe(0);
      expect((await app.query(`UPDATE app.resident_registrations SET status = 'approved', reviewed_at = now() WHERE id = $1`, [ids.regB])).rowCount).toBe(0);
      expect((await app.query(`UPDATE app.resident_links SET ended_at = now(), end_reason = 'x' WHERE id = $1`, [ids.linkB])).rowCount).toBe(0);
    });
  });

  it('não grava cadastro de A apontando para unidade ou link de B', async () => {
    await asTenant(ids.tA, async () => {
      await app.query('SAVEPOINT a');
      await expect(
        app.query(`INSERT INTO app.resident_registrations (tenant_id, link_id, unit_id, data, privacy_version) VALUES ($1, $2, $3, '{}', '1.0.0')`, [
          ids.tA,
          ids.linkA,
          ids.unitB,
        ]),
      ).rejects.toThrow(/foreign key/);
      await app.query('ROLLBACK TO SAVEPOINT a');
      await expect(
        app.query(`INSERT INTO app.resident_registrations (tenant_id, link_id, unit_id, data, privacy_version) VALUES ($1, $2, $3, '{}', '1.0.0')`, [
          ids.tA,
          ids.linkB,
          ids.unitA,
        ]),
      ).rejects.toThrow(/foreign key/);
      await app.query('ROLLBACK TO SAVEPOINT a');
      await expect(
        app.query(`INSERT INTO app.resident_registrations (tenant_id, link_id, unit_id, data, privacy_version) VALUES ($1, $2, $3, '{}', '1.0.0')`, [
          ids.tB,
          ids.linkB,
          ids.unitB,
        ]),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it('o token abre só o próprio link; sem liberação, vencido ou revogado não é utilizável', async () => {
    await app.query("SELECT set_config('app.tenant_id', '', false)");
    const get = async (tok: string) => (await app.query('SELECT * FROM app.resident_link_by_token($1)', [h(tok)])).rows[0];
    expect(await get(`nao-existe-${s}`)).toBeUndefined();
    expect(await get(`tok-a-${s}`)).toMatchObject({ tenant_id: ids.tA, tenant_name: 'Moradores A', usable: true });
    // B não liberou o cadastro de moradores.
    expect((await get(`tok-b-${s}`)).usable).toBe(false);
    await admin.query(
      `INSERT INTO app.resident_links (tenant_id, token_hash, label, created_at, expires_at) VALUES ($1, $2, 'Velho', now() - interval '2 days', now() - interval '1 day')`,
      [ids.tA, h(`tok-old-${s}`)],
    );
    expect((await get(`tok-old-${s}`)).usable).toBe(false);
    const rev = (await link(ids.tA, `tok-rev-${s}`)).rows[0].id;
    await admin.query(`UPDATE app.resident_links SET ended_at = now(), end_reason = 'Revogado' WHERE id = $1`, [rev]);
    expect((await get(`tok-rev-${s}`)).usable).toBe(false);
  });

  it('recusa exige motivo e não há DELETE', async () => {
    await asTenant(ids.tA, async () => {
      const r = await app.query(
        `INSERT INTO app.resident_registrations (tenant_id, link_id, unit_id, data, privacy_version) VALUES ($1, $2, $3, '{}', '1.0.0') RETURNING id`,
        [ids.tA, ids.linkA, ids.unitA],
      );
      await app.query('SAVEPOINT a');
      await expect(app.query(`UPDATE app.resident_registrations SET status = 'rejected', reviewed_at = now() WHERE id = $1`, [r.rows[0].id])).rejects.toThrow(
        /check/,
      );
      await app.query('ROLLBACK TO SAVEPOINT a');
      await expect(app.query('DELETE FROM app.resident_registrations WHERE id = $1', [r.rows[0].id])).rejects.toThrow(/permission denied/);
      await app.query('ROLLBACK TO SAVEPOINT a');
      await expect(app.query('DELETE FROM app.resident_links WHERE id = $1', [ids.linkA])).rejects.toThrow(/permission denied/);
    });
  });
});
