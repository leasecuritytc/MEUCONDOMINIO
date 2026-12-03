/**
 * Billing da plataforma (migração 0011, M13): tabelas de plataforma invisíveis ao s3c_app, isolamento por condomínio
 * em contrato/assinatura/fatura/consumo, um contrato vigente, uma fatura mensal viva por ciclo, sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const TENANT_TABLES = ['contracts', 'subscriptions', 'platform_invoices', 'usage_counters'];
const PLATFORM_TABLES = ['catalog_items', 'platform_asaas_config', 'platform_asaas_events'];
const ITEMS = `'[{"code":"pro","kind":"plan"}]'::jsonb`;

describe.skipIf(!APP_URL || !ADMIN_URL)('billing da plataforma', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', u: '', invB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const contract = (t: string, v: number, current: boolean) =>
    `INSERT INTO app.contracts (tenant_id, version, current, starts_on, units_contracted, items, created_by) VALUES ('${t}', ${v}, ${current}, '2026-12-01', 50, ${ITEMS}, '${ids.u}')`;
  const invoice = (t: string, cycle: string, ref: string, status = 'draft') =>
    `INSERT INTO app.platform_invoices (tenant_id, cycle, contract_version, due_date, lines, total_cents, external_reference, status) VALUES ('${t}', '${cycle}', 1, '2026-12-10', '[{"code":"pro"}]'::jsonb, 25000, '${ref}', '${status}') RETURNING id`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Bil A', lpad($1, 14, '5'), 'active', 10),
       ('condominium','vertical','Bil B', lpad($1, 14, '6'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`bil-${s}`])).rows[0].id;
    await admin.query(contract(ids.tA, 1, true));
    await admin.query(contract(ids.tB, 1, true));
    await admin.query(`INSERT INTO app.subscriptions (tenant_id) VALUES ($1), ($2)`, [ids.tA, ids.tB]);
    ids.invB = (await admin.query(invoice(ids.tB, '2026-12', `ref-b-${s}`))).rows[0].id;
    await admin.query(`INSERT INTO app.usage_counters (tenant_id, meter, cycle, quantity) VALUES ($1,'sms','2026-12',3)`, [ids.tB]);
  });

  afterAll(async () => {
    // As linhas de teste não podem aparecer no painel da plataforma: limpa o que este arquivo criou.
    const t = [ids.tA, ids.tB].filter(Boolean);
    if (t.length) {
      await admin?.query(`DELETE FROM app.usage_counters WHERE tenant_id = ANY($1)`, [t]);
      await admin?.query(`DELETE FROM app.platform_invoices WHERE tenant_id = ANY($1)`, [t]);
      await admin?.query(`DELETE FROM app.subscriptions WHERE tenant_id = ANY($1)`, [t]);
      await admin?.query(`DELETE FROM app.contracts WHERE tenant_id = ANY($1)`, [t]);
    }
    await admin?.query(`DELETE FROM app.catalog_items WHERE code LIKE 't\\_%' AND name = 'Item ok'`);
    await app?.end();
    await admin?.end();
  });

  it.each(TENANT_TABLES)('RLS: %s só mostra as linhas do próprio condomínio', async (table) => {
    await asTenant(ids.tA, async () => {
      const r = await app.query(`SELECT tenant_id FROM app.${table}`);
      expect(r.rows.every((x) => x.tenant_id === ids.tA)).toBe(true);
    });
    await asTenant(ids.tB, async () => {
      expect((await app.query(`SELECT 1 FROM app.${table} WHERE tenant_id = $1`, [ids.tB])).rowCount).toBeGreaterThan(0);
      expect((await app.query(`SELECT 1 FROM app.${table} WHERE tenant_id = $1`, [ids.tA])).rowCount).toBe(0);
    });
  });

  it.each(PLATFORM_TABLES)('plataforma: %s é invisível ao s3c_app', async (table) => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(`SELECT 1 FROM app.${table}`)).rejects.toThrow(/permission denied/);
    });
  });

  it('o condomínio não escreve em fatura nem em contrato (só aceita o contrato)', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(invoice(ids.tA, '2027-01', `x-${s}`))).rejects.toThrow(/permission denied/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(`UPDATE app.contracts SET units_contracted = 1 WHERE tenant_id=$1`, [ids.tA])).rejects.toThrow(/permission denied/);
    });
    await asTenant(ids.tA, async () => {
      const r = await app.query(`UPDATE app.contracts SET accepted_by=$2, accepted_at=now() WHERE tenant_id=$1 AND current`, [ids.tA, ids.u]);
      expect(r.rowCount).toBe(1);
    });
  });

  it('não apaga: nenhum DELETE concedido', async () => {
    await asTenant(ids.tB, async () => {
      await expect(app.query(`DELETE FROM app.platform_invoices WHERE tenant_id=$1`, [ids.tB])).rejects.toThrow(/permission denied/);
    });
  });

  it('um contrato vigente por condomínio', async () => {
    await expect(admin.query(contract(ids.tA, 2, true))).rejects.toThrow(/contracts_one_current/);
    await admin.query(contract(ids.tA, 2, false));
  });

  it('aceite exige autor e data juntos; prazos de cobrança precisam crescer', async () => {
    await expect(admin.query(`UPDATE app.contracts SET accepted_at=now() WHERE tenant_id=$1 AND version=2`, [ids.tA])).rejects.toThrow(/check/);
    await expect(admin.query(`UPDATE app.contracts SET restricted_days=10 WHERE tenant_id=$1 AND version=2`, [ids.tA])).rejects.toThrow(/check/);
  });

  it('uma fatura mensal viva por ciclo; cancelada libera o ciclo', async () => {
    await expect(admin.query(invoice(ids.tB, '2026-12', `ref-b2-${s}`))).rejects.toThrow(/platform_invoices_cycle_uq/);
    await admin.query(`UPDATE app.platform_invoices SET status='cancelled', cancel_reason='Emitida por engano no ciclo' WHERE id=$1`, [ids.invB]);
    const r = await admin.query(invoice(ids.tB, '2026-12', `ref-b3-${s}`));
    expect(r.rowCount).toBe(1);
  });

  it('referência externa única por condomínio e fatura exige contrato existente', async () => {
    await expect(admin.query(invoice(ids.tB, '2027-02', `ref-b3-${s}`))).rejects.toThrow(/duplicate|unique/);
    await expect(admin.query(`INSERT INTO app.platform_invoices (tenant_id, cycle, contract_version, due_date, lines, total_cents, external_reference) VALUES ($1,'2027-03',9,'2027-03-10','[{"a":1}]'::jsonb,100,'ref-v9-${s}')`, [ids.tB])).rejects.toThrow(/foreign key/);
  });

  it('fatura paga exige data do pagamento e emitida exige id no Asaas; cancelamento exige motivo', async () => {
    await expect(admin.query(invoice(ids.tB, '2027-04', `ref-i-${s}`, 'issued'))).rejects.toThrow(/check/);
    await expect(admin.query(invoice(ids.tB, '2027-05', `ref-p-${s}`, 'cancelled'))).rejects.toThrow(/check/);
  });

  it('catálogo: piso só no plano, franquia só no medido, encerrar exige motivo', async () => {
    const code = `t_${s}`;
    await expect(admin.query(`INSERT INTO app.catalog_items (code, kind, name, unit_price_cents, floor_cents) VALUES ($1,'addon_fixed','Item x',100,50)`, [code])).rejects.toThrow(/check/);
    await expect(admin.query(`INSERT INTO app.catalog_items (code, kind, name, unit_price_cents, included_qty) VALUES ($1,'plan','Plano x',100,5)`, [code])).rejects.toThrow(/check/);
    await admin.query(`INSERT INTO app.catalog_items (code, kind, name, unit_price_cents) VALUES ($1,'addon_fixed','Item ok',100)`, [code]);
    await expect(admin.query(`UPDATE app.catalog_items SET retired_at=now() WHERE code=$1`, [code])).rejects.toThrow(/check/);
  });
});
