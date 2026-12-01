/**
 * Financeiro (migração 0009, M05): isolamento por condomínio nas cinco tabelas, FKs compostas,
 * regras de dinheiro/estado, webhook único por evento e sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('financeiro', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', u: '', unitA: '', unitB: '', perA: '', perB: '', periodA: '', periodB: '', chargeB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const period = (t: string, extra = '') =>
    `INSERT INTO app.fee_periods (tenant_id, competence, description, kind, method, total_cents, due_date, created_by ${extra ? ', ' + extra.split('|')[0] : ''})
     VALUES ('${t}', '2026-12', 'Taxa de dezembro', 'ordinary', 'equal', 100000, '2026-12-10', '${ids.u}' ${extra ? ', ' + extra.split('|')[1] : ''}) RETURNING id`;
  const charge = (t: string, unit: string, person: string, per: string | null, ref: string, cols = '', vals = '') =>
    `INSERT INTO app.charges (tenant_id, period_id, unit_id, payer_person_id, kind, description, amount_cents, due_date, external_reference ${cols})
     VALUES ('${t}', ${per ? `'${per}'` : 'NULL'}, '${unit}', '${person}', 'ordinary', 'Taxa', 5000, '2026-12-10', '${ref}' ${vals}) RETURNING id`.replace(`VALUES ('${t}', ${per ? `'${per}'` : 'NULL'},`, `VALUES ('${t}', ${per ? `'${per}'` : 'NULL'},`);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Fin A', lpad($1, 14, '5'), 'active', 10),
       ('condominium','vertical','Fin B', lpad($1, 14, '6'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`fin-${s}`])).rows[0].id;
    const unit = async (tenant: string) => (await admin.query(`INSERT INTO app.units (tenant_id, code, kind) VALUES ($1, '1', 'apartment') RETURNING id`, [tenant])).rows[0].id;
    const person = async (tenant: string) => (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1, 'Pagador') RETURNING id`, [tenant])).rows[0].id;
    ids.unitA = await unit(ids.tA);
    ids.unitB = await unit(ids.tB);
    ids.perA = await person(ids.tA);
    ids.perB = await person(ids.tB);
    ids.periodA = (await admin.query(period(ids.tA))).rows[0].id;
    ids.periodB = (await admin.query(period(ids.tB))).rows[0].id;
    ids.chargeB = (await admin.query(charge(ids.tB, ids.unitB, ids.perB, ids.periodB, `ref-b-${s}`))).rows[0].id;
    await admin.query(`INSERT INTO app.asaas_events (tenant_id, event_id, type, payload) VALUES ($1,'evt_1','PAYMENT_RECEIVED','{}')`, [ids.tB]);
    await admin.query(`INSERT INTO app.finance_settings (tenant_id) VALUES ($1)`, [ids.tB]);
    await admin.query(`INSERT INTO app.asaas_connections (tenant_id, mode) VALUES ($1,'mock')`, [ids.tB]);
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('um condomínio não enxerga as cobranças, competências, eventos nem a conexão do outro', async () => {
    await asTenant(ids.tA, async () => {
      for (const t of ['fee_periods', 'charges', 'asaas_events', 'finance_settings', 'asaas_connections']) {
        const r = await app.query(`SELECT * FROM app.${t} WHERE tenant_id = $1`, [ids.tB]);
        expect(r.rowCount, t).toBe(0);
      }
      const own = await app.query(`SELECT id FROM app.fee_periods`);
      expect(own.rows.map((r) => r.id)).toEqual([ids.periodA]);
    });
  });

  it('sem condomínio definido a RLS não devolve nada (falha fechada)', async () => {
    expect((await app.query(`SELECT * FROM app.charges`)).rowCount).toBe(0);
  });

  it('não grava no outro condomínio nem aponta para unidade/pessoa/competência de outro', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(charge(ids.tB, ids.unitB, ids.perB, ids.periodB, 'x1'))).rejects.toThrow(/row-level security/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(charge(ids.tA, ids.unitB, ids.perA, ids.periodA, 'x2'))).rejects.toThrow(/charges_tenant_id_unit_id_fkey|foreign key/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(charge(ids.tA, ids.unitA, ids.perB, ids.periodA, 'x3'))).rejects.toThrow(/foreign key/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(charge(ids.tA, ids.unitA, ids.perA, ids.periodB, 'x4'))).rejects.toThrow(/foreign key/);
    });
  });

  it('dinheiro: valor positivo e inteiro; multa ≤ 2% e juros ≤ 1%', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(charge(ids.tA, ids.unitA, ids.perA, null, 'neg').replace('5000', '-5'))).rejects.toThrow(/amount_cents/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(charge(ids.tA, ids.unitA, ids.perA, null, 'multa', ', fine_bp', ', 201'))).rejects.toThrow(/fine_bp/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(`UPDATE app.finance_settings SET interest_bp = 101`)).resolves.toBeDefined();
      await expect(app.query(`INSERT INTO app.finance_settings (tenant_id, interest_bp) VALUES ('${ids.tA}', 101)`)).rejects.toThrow(/interest_bp/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(`INSERT INTO app.fee_periods (tenant_id, competence, description, kind, method, total_cents, due_date, created_by) VALUES ('${ids.tA}','2026-13','Taxa errada','ordinary','equal',1000,'2026-12-10','${ids.u}')`)).rejects.toThrow(/competence/);
    });
  });

  it('uma cobrança viva por unidade em cada competência; cancelada libera a reemissão', async () => {
    await admin.query(charge(ids.tA, ids.unitA, ids.perA, ids.periodA, `dup1-${s}`));
    await expect(admin.query(charge(ids.tA, ids.unitA, ids.perA, ids.periodA, `dup2-${s}`))).rejects.toThrow(/charges_period_unit_uq/);
    await admin.query(`UPDATE app.charges SET status='cancelled' WHERE external_reference = $1`, [`dup1-${s}`]);
    await expect(admin.query(charge(ids.tA, ids.unitA, ids.perA, ids.periodA, `dup3-${s}`))).resolves.toBeDefined();
  });

  it('pagamento exige data e origem; baixa manual exige motivo', async () => {
    const q = (cols: string, vals: string, ref: string) => admin.query(charge(ids.tA, ids.unitA, ids.perA, null, ref, cols, vals));
    await expect(q(`, status`, `, 'received'`, `p1-${s}`)).rejects.toThrow(/charges_check/);
    await expect(q(`, paid_at, paid_via`, `, now(), 'manual'`, `p2-${s}`)).rejects.toThrow(/charges_check/);
    await expect(q(`, paid_at, paid_via, manual_reason, status`, `, now(), 'manual', 'Pagou em dinheiro na portaria', 'received'`, `p3-${s}`)).resolves.toBeDefined();
  });

  it('webhook: o mesmo evento não entra duas vezes e o id do pagamento Asaas é único', async () => {
    await expect(admin.query(`INSERT INTO app.asaas_events (tenant_id, event_id, type, payload) VALUES ($1,'evt_1','PAYMENT_RECEIVED','{}')`, [ids.tB])).rejects.toThrow(/asaas_events_tenant_id_event_id_key/);
    await admin.query(`INSERT INTO app.asaas_events (tenant_id, event_id, type, payload) VALUES ($1,'evt_1','PAYMENT_RECEIVED','{}')`, [ids.tA]); // outro condomínio pode repetir o id
    await admin.query(`UPDATE app.charges SET issue_status='issued', asaas_payment_id=$2 WHERE id=$1`, [ids.chargeB, `pay_${s}`]);
    await expect(admin.query(`INSERT INTO app.charges (tenant_id, unit_id, payer_person_id, kind, description, amount_cents, due_date, external_reference, issue_status, asaas_payment_id) VALUES ($1,$2,$3,'other','Avulsa',100,'2026-12-10','av-${s}','issued',$4)`, [ids.tB, ids.unitB, ids.perB, `pay_${s}`])).rejects.toThrow(/charges_asaas_payment_uq/);
    await expect(admin.query(`UPDATE app.charges SET issue_status='issued', asaas_payment_id=NULL WHERE id=$1`, [ids.chargeB])).rejects.toThrow(/charges_check/);
  });

  it('conexão marcada como conectada exige chave cifrada, token e CNPJ; só os 4 últimos caracteres', async () => {
    await expect(admin.query(`UPDATE app.asaas_connections SET status='connected' WHERE tenant_id=$1`, [ids.tB])).rejects.toThrow(/asaas_connections_check/);
    await expect(admin.query(`UPDATE app.asaas_connections SET api_key_last4='abcdef' WHERE tenant_id=$1`, [ids.tB])).rejects.toThrow(/api_key_last4/);
  });

  it('a API não apaga: sem DELETE em nenhuma tabela do financeiro', async () => {
    for (const t of ['fee_periods', 'charges', 'asaas_events', 'finance_settings', 'asaas_connections']) {
      await asTenant(ids.tB, async () => {
        await expect(app.query(`DELETE FROM app.${t}`), t).rejects.toThrow(/permission denied/);
      });
    }
  });
});
