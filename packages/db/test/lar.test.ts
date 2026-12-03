/**
 * Perfil, composição do lar e opt-in do diretório (migração 0006, sprint S4):
 * integridade das colunas novas e isolamento por condomínio (sem tabela nova, mesma RLS).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('lar e perfil', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', uA: '', unitA: '', unitB: '', personB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.uA]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Lar A', lpad($1, 14, '3'), 'active', 10),
       ('condominium','vertical','Lar B', lpad($1, 14, '4'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.uA = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`lar-${s}`])).rows[0].id;
    ids.unitA = (await admin.query(`INSERT INTO app.units (tenant_id, code, kind) VALUES ($1, '1', 'apartment') RETURNING id`, [ids.tA])).rows[0].id;
    ids.unitB = (await admin.query(`INSERT INTO app.units (tenant_id, code, kind, declared_count, declared_at) VALUES ($1, '1', 'apartment', 4, now()) RETURNING id`, [ids.tB])).rows[0].id;
    ids.personB = (await admin.query(`INSERT INTO app.people (tenant_id, full_name, directory_opt_in) VALUES ($1, 'Pessoa B', true) RETURNING id`, [ids.tB])).rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('A não vê nem altera a composição do lar nem o opt-in de B', async () => {
    await asTenant(ids.tA, async () => {
      expect((await app.query('SELECT 1 FROM app.units WHERE id = $1', [ids.unitB])).rowCount).toBe(0);
      expect((await app.query('UPDATE app.units SET declared_count = 0 WHERE id = $1', [ids.unitB])).rowCount).toBe(0);
      expect((await app.query('UPDATE app.people SET directory_opt_in = false WHERE id = $1', [ids.personB])).rowCount).toBe(0);
    });
    expect((await admin.query('SELECT declared_count FROM app.units WHERE id = $1', [ids.unitB])).rows[0].declared_count).toBe(4);
  });

  it('A não muda o perfil (nomes) de B', async () => {
    await asTenant(ids.tA, async () => {
      expect((await app.query(`UPDATE app.tenants SET label_unit = 'Flat' WHERE id = $1`, [ids.tB])).rowCount).toBe(0);
    });
  });

  it('quantidade declarada e data andam juntas; limites e situações válidas', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query('UPDATE app.units SET declared_count = 3 WHERE id = $1', [ids.unitA])).rejects.toThrow(/units_declared_chk/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query('UPDATE app.units SET declared_count = 31, declared_at = now() WHERE id = $1', [ids.unitA])).rejects.toThrow(/check constraint/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(`UPDATE app.units SET occupancy_status = 'abandonada' WHERE id = $1`, [ids.unitA])).rejects.toThrow(/check constraint/);
    });
    await asTenant(ids.tA, async () => {
      await app.query(`UPDATE app.units SET declared_count = 3, declared_at = now(), occupancy_status = 'occupied_owner' WHERE id = $1`, [ids.unitA]);
    });
  });

  it('perfil: nomes com limite e portaria válida', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(`UPDATE app.tenants SET label_unit = $2 WHERE id = $1`, [ids.tA, 'x'.repeat(31)])).rejects.toThrow(/check constraint/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(`UPDATE app.tenants SET concierge = 'drone' WHERE id = $1`, [ids.tA])).rejects.toThrow(/check constraint/);
    });
    await asTenant(ids.tA, async () => {
      await app.query(`UPDATE app.tenants SET label_unit = 'Flat', concierge = 'remote' WHERE id = $1`, [ids.tA]);
    });
  });

  it('opt-in do diretório começa desligado (LGPD)', async () => {
    await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1, 'Sem opt-in')`, [ids.tA]);
    const r = await admin.query(`SELECT directory_opt_in FROM app.people WHERE tenant_id = $1 AND full_name = 'Sem opt-in'`, [ids.tA]);
    expect(r.rows[0].directory_opt_in).toBe(false);
  });
});
