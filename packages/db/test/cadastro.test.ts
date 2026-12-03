/**
 * Cadastro (migração 0004, sprint S3): isolamento, chaves compostas entre condomínios,
 * proibição de exclusão e regras de integridade.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('cadastro do condomínio', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', uA: '', structB: '', unitB: '' };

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
       ('condominium','vertical','Cad A', lpad($1, 14, '5'), 'active', 10),
       ('condominium','horizontal','Cad B', lpad($1, 14, '6'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.uA = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`cad-${s}`])).rows[0].id;
    ids.structB = (await admin.query(`INSERT INTO app.structures (tenant_id, kind, name) VALUES ($1, 'street', 'Rua B') RETURNING id`, [ids.tB])).rows[0].id;
    ids.unitB = (await admin.query(`INSERT INTO app.units (tenant_id, structure_id, code, kind) VALUES ($1, $2, '1', 'house') RETURNING id`, [ids.tB, ids.structB])).rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('condomínio A não vê a estrutura nem as unidades de B', async () => {
    await asTenant(ids.tA, async () => {
      expect((await app.query('SELECT id FROM app.structures WHERE id = $1', [ids.structB])).rowCount).toBe(0);
      expect((await app.query('SELECT id FROM app.units WHERE id = $1', [ids.unitB])).rowCount).toBe(0);
    });
  });

  it('A não consegue pendurar unidade na estrutura de B, mesmo sabendo o id (chave composta)', async () => {
    await asTenant(ids.tA, async () => {
      await expect(
        app.query(`INSERT INTO app.units (tenant_id, structure_id, code, kind) VALUES ($1, $2, '99', 'house')`, [ids.tA, ids.structB]),
      ).rejects.toThrow(/foreign key/);
    });
  });

  it('A não consegue vincular pessoa sua à unidade de B', async () => {
    await asTenant(ids.tA, async () => {
      const p = await app.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1, 'Pessoa A') RETURNING id`, [ids.tA]);
      await expect(
        app.query(`INSERT INTO app.occupancies (tenant_id, unit_id, person_id, relation) VALUES ($1, $2, $3, 'owner')`, [ids.tA, ids.unitB, p.rows[0].id]),
      ).rejects.toThrow(/foreign key/);
    });
  });

  it('a API não apaga cadastro (sem DELETE)', async () => {
    for (const table of ['units', 'people', 'occupancies', 'vehicles', 'pets', 'structures']) {
      await asTenant(ids.tA, async () => {
        await expect(app.query(`DELETE FROM app.${table}`)).rejects.toThrow(/permission denied/);
      });
    }
  });

  it('um único responsável financeiro ativo por unidade e placa única no condomínio', async () => {
    await asTenant(ids.tA, async () => {
      const u = await app.query(`INSERT INTO app.units (tenant_id, code, kind) VALUES ($1, '101', 'apartment') RETURNING id`, [ids.tA]);
      const unit = u.rows[0].id;
      const ps = await app.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1, 'P1'), ($1, 'P2') RETURNING id`, [ids.tA]);
      await app.query(`INSERT INTO app.occupancies (tenant_id, unit_id, person_id, relation, is_financial_responsible) VALUES ($1, $2, $3, 'owner', true)`, [
        ids.tA,
        unit,
        ps.rows[0].id,
      ]);
      await app.query('SAVEPOINT sp');
      await expect(
        app.query(`INSERT INTO app.occupancies (tenant_id, unit_id, person_id, relation, is_financial_responsible) VALUES ($1, $2, $3, 'tenant', true)`, [
          ids.tA,
          unit,
          ps.rows[1].id,
        ]),
      ).rejects.toThrow(/occupancies_one_payer/);
      await app.query('ROLLBACK TO SAVEPOINT sp');
      await app.query(`INSERT INTO app.vehicles (tenant_id, unit_id, kind, plate) VALUES ($1, $2, 'car', 'ABC1D23')`, [ids.tA, unit]);
      await expect(app.query(`INSERT INTO app.vehicles (tenant_id, unit_id, kind, plate) VALUES ($1, $2, 'car', 'ABC1D23')`, [ids.tA, unit])).rejects.toThrow(
        /vehicles_plate_uq/,
      );
    });
  });

  it('caminho da estrutura respeita a hierarquia', async () => {
    await asTenant(ids.tA, async () => {
      const b = await app.query(`INSERT INTO app.structures (tenant_id, kind, name) VALUES ($1, 'block', 'Bloco A') RETURNING id`, [ids.tA]);
      const f = await app.query(`INSERT INTO app.structures (tenant_id, parent_id, kind, name, depth) VALUES ($1, $2, 'floor', 'Andar 3', 2) RETURNING id`, [
        ids.tA,
        b.rows[0].id,
      ]);
      const r = await app.query('SELECT app.structure_path($1) AS p', [f.rows[0].id]);
      expect(r.rows[0].p).toBe('Bloco A › Andar 3');
    });
  });
});
