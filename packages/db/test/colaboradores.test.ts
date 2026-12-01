/**
 * Colaboradores e empresas terceirizadas (migração 0005, sprint S4): isolamento por condomínio,
 * chaves compostas, regras de integridade e proibição de exclusão.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const WIN = JSON.stringify([{ weekdays: [1, 3, 5], startTime: '08:00', endTime: '17:00' }]);

describe.skipIf(!APP_URL || !ADMIN_URL)('colaboradores', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', uA: '', personA: '', personB: '', companyB: '', unitB: '', staffB: '' };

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
       ('condominium','vertical','Col A', lpad($1, 14, '7'), 'active', 10),
       ('condominium','vertical','Col B', lpad($1, 14, '8'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.uA = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`col-${s}`])).rows[0].id;
    ids.personA = (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1, 'Zelador A') RETURNING id`, [ids.tA])).rows[0].id;
    ids.personB = (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1, 'Porteiro B') RETURNING id`, [ids.tB])).rows[0].id;
    ids.unitB = (await admin.query(`INSERT INTO app.units (tenant_id, code, kind) VALUES ($1, '1', 'house') RETURNING id`, [ids.tB])).rows[0].id;
    ids.companyB = (
      await admin.query(`INSERT INTO app.service_companies (tenant_id, legal_name, cnpj, service_type, contract_start) VALUES ($1, 'Portaria B', '04252011000110', 'Portaria', current_date) RETURNING id`, [ids.tB])
    ).rows[0].id;
    ids.staffB = (
      await admin.query(
        `INSERT INTO app.staff_assignments (tenant_id, person_id, scope, function, employment_type, service_company_id, access_windows)
         VALUES ($1, $2, 'tenant_staff', 'doorman', 'outsourced', $3, $4) RETURNING id`,
        [ids.tB, ids.personB, ids.companyB, WIN],
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('A não vê empresas, colaboradores nem documentos de B', async () => {
    await admin.query(`INSERT INTO app.staff_documents (tenant_id, assignment_id, kind) VALUES ($1, $2, 'aso')`, [ids.tB, ids.staffB]);
    await asTenant(ids.tA, async () => {
      expect((await app.query('SELECT 1 FROM app.service_companies WHERE id = $1', [ids.companyB])).rowCount).toBe(0);
      expect((await app.query('SELECT 1 FROM app.staff_assignments WHERE id = $1', [ids.staffB])).rowCount).toBe(0);
      expect((await app.query('SELECT 1 FROM app.staff_documents WHERE assignment_id = $1', [ids.staffB])).rowCount).toBe(0);
    });
  });

  it('A não grava em nome de B (WITH CHECK)', async () => {
    await asTenant(ids.tA, async () => {
      await expect(
        app.query(`INSERT INTO app.service_companies (tenant_id, legal_name, cnpj, service_type, contract_start) VALUES ($1, 'X', '11222333000181', 'Limpeza', current_date)`, [ids.tB]),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it('A não liga colaborador seu à empresa, à unidade ou à pessoa de B (chave composta)', async () => {
    await asTenant(ids.tA, async () => {
      await expect(
        app.query(`INSERT INTO app.staff_assignments (tenant_id, person_id, scope, function, employment_type, service_company_id, access_windows) VALUES ($1, $2, 'tenant_staff', 'doorman', 'outsourced', $3, $4)`, [
          ids.tA,
          ids.personA,
          ids.companyB,
          WIN,
        ]),
      ).rejects.toThrow(/foreign key/);
    });
    await asTenant(ids.tA, async () => {
      await expect(
        app.query(`INSERT INTO app.staff_assignments (tenant_id, person_id, scope, function, employment_type, unit_id, access_windows) VALUES ($1, $2, 'unit_staff', 'housekeeper', 'freelancer', $3, $4)`, [
          ids.tA,
          ids.personA,
          ids.unitB,
          WIN,
        ]),
      ).rejects.toThrow(/foreign key/);
    });
    await asTenant(ids.tA, async () => {
      await expect(
        app.query(`INSERT INTO app.staff_assignments (tenant_id, person_id, scope, function, employment_type, access_windows) VALUES ($1, $2, 'tenant_staff', 'janitor', 'clt', $3)`, [ids.tA, ids.personB, WIN]),
      ).rejects.toThrow(/foreign key/);
    });
  });

  it('regras: terceirizado exige empresa, da unidade exige unidade, ao menos uma janela', async () => {
    const insert = (scope: string, employment: string, windows: string) =>
      app.query(`INSERT INTO app.staff_assignments (tenant_id, person_id, scope, function, employment_type, access_windows) VALUES ($1, $2, $3, 'other', $4, $5)`, [
        ids.tA,
        ids.personA,
        scope,
        employment,
        windows,
      ]);
    await asTenant(ids.tA, () => expect(insert('tenant_staff', 'outsourced', WIN)).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, () => expect(insert('unit_staff', 'freelancer', WIN)).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, () => expect(insert('tenant_staff', 'clt', '[]')).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, async () => {
      await insert('tenant_staff', 'clt', WIN);
      await expect(insert('tenant_staff', 'clt', WIN)).rejects.toThrow(/staff_active_uq/);
    });
  });

  it('a API não apaga (sem DELETE)', async () => {
    for (const table of ['service_companies', 'staff_assignments', 'staff_documents']) {
      await asTenant(ids.tA, async () => {
        await expect(app.query(`DELETE FROM app.${table}`)).rejects.toThrow(/permission denied/);
      });
    }
  });
});
