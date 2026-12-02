/**
 * App de campo (migração 0017): isolamento por condomínio em visitas e ações idempotentes, FK composta para a OS,
 * uma visita aberta por OS e executante, saída depois da chegada, chave de idempotência única, sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const TABLES = ['work_order_visits', 'field_actions'];

describe.skipIf(!APP_URL || !ADMIN_URL)('app de campo', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', u: '', woB: '', woA: '' };
  const KEY = '123e4567-e89b-12d3-a456-426614174000';

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const visit = (t: string, wo: string, extra = '') => `INSERT INTO app.work_order_visits (tenant_id, work_order_id, user_id, arrived_at ${extra ? ',left_at' : ''}) VALUES ('${t}','${wo}','${ids.u}', now() - interval '2 hours' ${extra ? ',' + extra : ''})`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    [ids.tA, ids.tB] = (await admin.query(`INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
      ('condominium','vertical','Cam A', lpad($1,14,'8'),'active',10), ('condominium','vertical','Cam B', lpad($1,14,'9'),'active',10) RETURNING id`, [s])).rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1||'@x.com','U') RETURNING id`, [`cam-${s}`])).rows[0].id;
    const wo = async (t: string) => (await admin.query(`INSERT INTO app.work_orders (tenant_id, origin, title) VALUES ($1,'corrective','Trocar lâmpada do hall') RETURNING id`, [t])).rows[0].id;
    ids.woA = await wo(ids.tA);
    ids.woB = await wo(ids.tB);
    await admin.query(visit(ids.tB, ids.woB, 'now() - interval \'1 hour\''));
    await admin.query(`INSERT INTO app.field_actions (tenant_id, user_id, key) VALUES ($1,$2,$3)`, [ids.tB, ids.u, KEY]);
  });
  afterAll(async () => {
    if (ids.tA) {
      await admin.query(`DELETE FROM app.field_actions WHERE tenant_id = ANY($1)`, [[ids.tA, ids.tB]]);
      await admin.query(`DELETE FROM app.work_order_visits WHERE tenant_id = ANY($1)`, [[ids.tA, ids.tB]]);
      await admin.query(`DELETE FROM app.work_orders WHERE tenant_id = ANY($1)`, [[ids.tA, ids.tB]]);
      await admin.query(`DELETE FROM app.tenants WHERE id = ANY($1)`, [[ids.tA, ids.tB]]);
      await admin.query(`DELETE FROM app.users WHERE id=$1`, [ids.u]);
    }
    await app?.end();
    await admin?.end();
  });

  it.each(TABLES)('RLS: %s só mostra as linhas do próprio condomínio', async (table) => {
    await asTenant(ids.tA, async () => expect((await app.query(`SELECT 1 FROM app.${table}`)).rowCount).toBe(0));
    await asTenant(ids.tB, async () => expect((await app.query(`SELECT 1 FROM app.${table} WHERE tenant_id=$1`, [ids.tB])).rowCount).toBeGreaterThan(0));
  });

  it('o condomínio A não escreve no B nem aponta para OS do B', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(visit(ids.tB, ids.woB))).rejects.toThrow(/row-level security/);
    });
    await expect(admin.query(visit(ids.tA, ids.woB))).rejects.toThrow(/foreign key/);
  });

  it('uma visita aberta por OS e executante; saída não pode ser antes da chegada', async () => {
    await admin.query(visit(ids.tA, ids.woA));
    await expect(admin.query(visit(ids.tA, ids.woA))).rejects.toThrow(/duplicate|unique/);
    await expect(admin.query(`UPDATE app.work_order_visits SET left_at = arrived_at - interval '1 minute' WHERE work_order_id=$1`, [ids.woA])).rejects.toThrow(/check/);
    await admin.query(`UPDATE app.work_order_visits SET left_at = now() WHERE work_order_id=$1`, [ids.woA]);
    await admin.query(visit(ids.tA, ids.woA)); // fechada a anterior, abre outra
  });

  it('chave de idempotência única por condomínio e usuário; estado válido', async () => {
    await expect(admin.query(`INSERT INTO app.field_actions (tenant_id, user_id, key) VALUES ($1,$2,$3)`, [ids.tB, ids.u, KEY])).rejects.toThrow(/duplicate|unique/);
    await expect(admin.query(`UPDATE app.field_actions SET status='x' WHERE key=$1`, [KEY])).rejects.toThrow(/check/);
  });

  it('não apaga: nenhum DELETE concedido', async () => {
    for (const table of TABLES) {
      await asTenant(ids.tB, async () => {
        await expect(app.query(`DELETE FROM app.${table}`)).rejects.toThrow(/permission denied/);
      });
    }
  });
});
