/**
 * LGPD (migração 0012, M14): isolamento dos pedidos do titular, um pedido em andamento por tipo,
 * resposta exige texto/autor/data, anonimizado só em pedido de anonimização atendido, sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('lgpd', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', u: '', pA: '', pB: '', rB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const req = (t: string, p: string, kind: string, extra = '') =>
    `INSERT INTO app.data_subject_requests (tenant_id, person_id, requester_user_id, kind, description, due_on ${extra ? ', ' + extra.split('|')[0] : ''}) VALUES ('${t}','${p}','${ids.u}','${kind}','Quero saber quais dados vocês têm', current_date + 15 ${extra ? ', ' + extra.split('|')[1] : ''}) RETURNING id`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Lgpd A', lpad($1, 14, '7'), 'active', 10),
       ('condominium','vertical','Lgpd B', lpad($1, 14, '8'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`lgpd-${s}`])).rows[0].id;
    ids.pA = (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1,'Pessoa A') RETURNING id`, [ids.tA])).rows[0].id;
    ids.pB = (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1,'Pessoa B') RETURNING id`, [ids.tB])).rows[0].id;
    ids.rB = (await admin.query(req(ids.tB, ids.pB, 'access'))).rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('RLS: o condomínio A não vê pedidos do B', async () => {
    await asTenant(ids.tA, async () => {
      expect((await app.query(`SELECT 1 FROM app.data_subject_requests`)).rowCount).toBe(0);
    });
    await asTenant(ids.tB, async () => {
      expect((await app.query(`SELECT 1 FROM app.data_subject_requests WHERE id=$1`, [ids.rB])).rowCount).toBe(1);
    });
  });

  it('não cria pedido para pessoa de outro condomínio (FK composta)', async () => {
    await expect(admin.query(req(ids.tA, ids.pB, 'access'))).rejects.toThrow(/foreign key/);
  });

  it('o app não escreve em outro condomínio nem apaga', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(req(ids.tB, ids.pB, 'portability'))).rejects.toThrow(/row-level security/);
    });
    await asTenant(ids.tB, async () => {
      await expect(app.query(`DELETE FROM app.data_subject_requests WHERE id=$1`, [ids.rB])).rejects.toThrow(/permission denied/);
    });
  });

  it('um pedido em andamento por pessoa e tipo; respondido libera um novo', async () => {
    await expect(admin.query(req(ids.tB, ids.pB, 'access'))).rejects.toThrow(/dsr_one_open/);
    await admin.query(req(ids.tB, ids.pB, 'portability'));
    await admin.query(`UPDATE app.data_subject_requests SET status='fulfilled', resolution='Dados enviados ao titular', resolved_at=now(), handled_by=$2 WHERE id=$1`, [ids.rB, ids.u]);
    expect((await admin.query(req(ids.tB, ids.pB, 'access'))).rowCount).toBe(1);
  });

  it('resposta exige texto, autor e data; anonimizado só em anonimização atendida', async () => {
    await expect(admin.query(`UPDATE app.data_subject_requests SET status='rejected' WHERE tenant_id=$1 AND kind='portability'`, [ids.tB])).rejects.toThrow(/check/);
    await expect(admin.query(`UPDATE app.data_subject_requests SET anonymized=true WHERE tenant_id=$1 AND kind='access' AND status='open'`, [ids.tB])).rejects.toThrow(/check/);
  });

  it('prazo e tipo inválidos são recusados', async () => {
    await expect(admin.query(req(ids.tA, ids.pA, 'apagar_tudo'))).rejects.toThrow(/check/);
    await expect(admin.query(`INSERT INTO app.data_subject_requests (tenant_id, person_id, requester_user_id, kind, description, due_on) VALUES ($1,$2,$3,'access','curto',current_date)`, [ids.tA, ids.pA, ids.u])).rejects.toThrow(/check/);
  });
});
