/**
 * Manutenção (migração 0010, M06): isolamento por condomínio nas oito tabelas, FKs compostas,
 * regras da OS, geração preventiva única por plano+vencimento, histórico imutável e sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const TABLES = ['suppliers', 'assets', 'maintenance_plans', 'maintenance_settings', 'compliance_documents', 'work_orders', 'work_order_quotes', 'work_order_events'];

describe.skipIf(!APP_URL || !ADMIN_URL)('manutenção', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', u: '', supA: '', supB: '', assetA: '', assetB: '', planA: '', woB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const wo = (t: string, extra = '', vals = '') =>
    `INSERT INTO app.work_orders (tenant_id, origin, title ${extra}) VALUES ('${t}', 'corrective', 'Trocar lâmpada do hall' ${vals}) RETURNING id`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Man A', lpad($1, 14, '3'), 'active', 10),
       ('condominium','vertical','Man B', lpad($1, 14, '4'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`man-${s}`])).rows[0].id;
    const sup = async (tenant: string, cnpj: string) => (await admin.query(`INSERT INTO app.suppliers (tenant_id, kind, name, cnpj) VALUES ($1,'company','Elevadores Alfa',$2) RETURNING id`, [tenant, cnpj])).rows[0].id;
    ids.supA = await sup(ids.tA, '11222333000181');
    ids.supB = await sup(ids.tB, '11222333000181'); // o mesmo CNPJ pode ser fornecedor de dois condomínios
    const asset = async (tenant: string) => (await admin.query(`INSERT INTO app.assets (tenant_id, name, category) VALUES ($1,'Elevador A','elevator') RETURNING id`, [tenant])).rows[0].id;
    ids.assetA = await asset(ids.tA);
    ids.assetB = await asset(ids.tB);
    ids.planA = (await admin.query(`INSERT INTO app.maintenance_plans (tenant_id, asset_id, title, interval_unit, interval_count, next_due) VALUES ($1,$2,'Manutenção mensal','month',1,'2026-12-10') RETURNING id`, [ids.tA, ids.assetA])).rows[0].id;
    ids.woB = (await admin.query(wo(ids.tB))).rows[0].id;
    await admin.query(`INSERT INTO app.work_order_events (tenant_id, work_order_id, kind) VALUES ($1,$2,'created')`, [ids.tB, ids.woB]);
    await admin.query(`INSERT INTO app.maintenance_settings (tenant_id) VALUES ($1)`, [ids.tB]);
    await admin.query(`INSERT INTO app.compliance_documents (tenant_id, kind, title, issued_at, expires_at, created_by) VALUES ($1,'avcb','AVCB','2026-01-01','2027-01-01',$2)`, [ids.tB, ids.u]);
    await admin.query(`INSERT INTO app.work_order_quotes (tenant_id, work_order_id, supplier_id, amount_cents, deadline_days, valid_until, created_by) VALUES ($1,$2,$3,100000,5,'2027-01-01',$4)`, [ids.tB, ids.woB, ids.supB, ids.u]);
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('um condomínio não enxerga nada do outro nas oito tabelas', async () => {
    await asTenant(ids.tA, async () => {
      for (const t of TABLES) expect((await app.query(`SELECT * FROM app.${t} WHERE tenant_id = $1`, [ids.tB])).rowCount, t).toBe(0);
    });
  });

  it('sem condomínio definido a RLS não devolve nada (falha fechada)', async () => {
    expect((await app.query(`SELECT * FROM app.work_orders`)).rowCount).toBe(0);
  });

  it('não grava no outro condomínio nem liga OS a ativo, fornecedor ou plano de outro', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(wo(ids.tB))).rejects.toThrow(/row-level security/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(wo(ids.tA, ', asset_id', `, '${ids.assetB}'`))).rejects.toThrow(/foreign key/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(wo(ids.tA, ', supplier_id', `, '${ids.supB}'`))).rejects.toThrow(/foreign key/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(`INSERT INTO app.maintenance_plans (tenant_id, asset_id, title, interval_unit, interval_count, next_due) VALUES ('${ids.tA}','${ids.assetB}','Plano','month',1,'2026-12-10')`)).rejects.toThrow(/foreign key/);
    });
  });

  it('regras da OS: preventiva exige plano; estados exigem aprovação, fornecedor, motivo', async () => {
    await expect(admin.query(`INSERT INTO app.work_orders (tenant_id, origin, title) VALUES ($1,'preventive','Revisão mensal')`, [ids.tA])).rejects.toThrow(/work_orders_check/);
    await expect(admin.query(wo(ids.tA, ', status', `, 'approved'`))).rejects.toThrow(/work_orders_check/);
    await expect(admin.query(wo(ids.tA, ', status, approved_at', `, 'scheduled', now()`))).rejects.toThrow(/work_orders_check/);
    await expect(admin.query(wo(ids.tA, ', status', `, 'cancelled'`))).rejects.toThrow(/work_orders_check/);
    await expect(admin.query(wo(ids.tA, ', status, cancel_reason', `, 'cancelled', 'curto'`))).rejects.toThrow(/cancel_reason/);
    await expect(admin.query(wo(ids.tA, ', rating', ', 6'))).rejects.toThrow(/rating/);
    await expect(admin.query(wo(ids.tA, ', estimated_cents', ', -1'))).rejects.toThrow(/estimated_cents/);
  });

  it('geração preventiva é única por plano e vencimento', async () => {
    const q = `INSERT INTO app.work_orders (tenant_id, origin, title, plan_id, plan_due) VALUES ($1,'preventive','Manutenção mensal',$2,'2026-12-10')`;
    await admin.query(q, [ids.tA, ids.planA]);
    await expect(admin.query(q, [ids.tA, ids.planA])).rejects.toThrow(/work_orders_plan_due_uq/);
    await expect(admin.query(`${q} ON CONFLICT (plan_id, plan_due) WHERE plan_id IS NOT NULL DO NOTHING`, [ids.tA, ids.planA])).resolves.toBeDefined();
    await expect(admin.query(`INSERT INTO app.work_orders (tenant_id, origin, title, plan_id) VALUES ($1,'preventive','Sem vencimento',$2)`, [ids.tA, ids.planA])).rejects.toThrow(/work_orders_check/);
  });

  it('uma cotação por fornecedor e uma só escolhida por OS', async () => {
    const w = (await admin.query(wo(ids.tA))).rows[0].id;
    const sup2 = (await admin.query(`INSERT INTO app.suppliers (tenant_id, kind, name, cnpj) VALUES ($1,'company','Outra Empresa','45723174000110') RETURNING id`, [ids.tA])).rows[0].id;
    const q = (sup: string, sel: boolean) => admin.query(`INSERT INTO app.work_order_quotes (tenant_id, work_order_id, supplier_id, amount_cents, deadline_days, valid_until, selected, created_by) VALUES ($1,$2,$3,5000,3,'2027-01-01',$4,$5)`, [ids.tA, w, sup, sel, ids.u]);
    await q(ids.supA, true);
    await expect(q(ids.supA, false)).rejects.toThrow(/work_order_quotes_work_order_id_supplier_id_key/);
    await expect(q(sup2, true)).rejects.toThrow(/work_order_quotes_selected_uq/);
    await expect(admin.query(`INSERT INTO app.work_order_quotes (tenant_id, work_order_id, supplier_id, amount_cents, deadline_days, valid_until, created_by) VALUES ($1,$2,$3,0,3,'2027-01-01',$4)`, [ids.tA, w, sup2, ids.u])).rejects.toThrow(/amount_cents/);
  });

  it('fornecedor: CNPJ ou CPF conforme o tipo, sem duplicar ativo no mesmo condomínio', async () => {
    await expect(admin.query(`INSERT INTO app.suppliers (tenant_id, kind, name) VALUES ($1,'company','Sem CNPJ')`, [ids.tA])).rejects.toThrow(/suppliers_check/);
    await expect(admin.query(`INSERT INTO app.suppliers (tenant_id, kind, name, cnpj) VALUES ($1,'company','Duplicada','11222333000181')`, [ids.tA])).rejects.toThrow(/suppliers_cnpj_uq/);
    await expect(admin.query(`INSERT INTO app.suppliers (tenant_id, kind, name, cnpj) VALUES ($1,'individual','João','11222333000181')`, [ids.tA])).rejects.toThrow(/suppliers_check/);
  });

  it('documento: validade depois da emissão; encerrar exige motivo', async () => {
    await expect(admin.query(`INSERT INTO app.compliance_documents (tenant_id, kind, title, issued_at, expires_at, created_by) VALUES ($1,'avcb','Invertido','2026-02-01','2026-01-01',$2)`, [ids.tA, ids.u])).rejects.toThrow(/compliance_documents_check/);
    await expect(admin.query(`UPDATE app.assets SET ended_at = now() WHERE id = $1`, [ids.assetA])).rejects.toThrow(/assets_check/);
  });

  it('limites coerentes: conselho ≥ cotações; assembleia ≥ conselho', async () => {
    await expect(admin.query(`INSERT INTO app.maintenance_settings (tenant_id, quote_threshold_cents, council_threshold_cents) VALUES ($1, 500000, 100000)`, [ids.tA])).rejects.toThrow(/maintenance_settings_check/);
  });

  it('o histórico não muda e a API não apaga nada', async () => {
    await asTenant(ids.tB, async () => {
      await expect(app.query(`UPDATE app.work_order_events SET note = 'x'`)).rejects.toThrow(/permission denied/);
    });
    for (const t of TABLES) {
      await asTenant(ids.tB, async () => {
        await expect(app.query(`DELETE FROM app.${t}`), t).rejects.toThrow(/permission denied/);
      });
    }
  });
});
