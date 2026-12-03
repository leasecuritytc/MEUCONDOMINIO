/**
 * NFS-e e comissão (migração 0016): tabelas de plataforma invisíveis ao s3c_app, uma comissão por fatura,
 * um revendedor vigente por condomínio, um repasse em aberto por revendedor, repasse pago exige aprovação, sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const TABLES = ['resellers', 'reseller_tenants', 'commission_transfers', 'commission_entries'];

describe.skipIf(!APP_URL || !ADMIN_URL)('nfse e comissão', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { t: '', t2: '', u: '', r: '', inv: '', inv2: '', tr: '' };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    [ids.t, ids.t2] = (await admin.query(`INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
      ('condominium','vertical','Com A', lpad($1,14,'5'),'active',10), ('condominium','vertical','Com B', lpad($1,14,'6'),'active',10) RETURNING id`, [s])).rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1||'@x.com','U') RETURNING id`, [`com-${s}`])).rows[0].id;
    await admin.query(`INSERT INTO app.contracts (tenant_id, version, current, starts_on, units_contracted, items, created_by) VALUES ($1,1,true,'2026-12-01',50,'[{"code":"pro","kind":"plan"}]'::jsonb,$2),($3,1,true,'2026-12-01',50,'[{"code":"pro","kind":"plan"}]'::jsonb,$2)`, [ids.t, ids.u, ids.t2]);
    const inv = (t: string, cycle: string) => admin.query(`INSERT INTO app.platform_invoices (tenant_id, cycle, contract_version, due_date, lines, total_cents, external_reference) VALUES ($1,$2,1,'2026-12-10','[{"description":"x","cents":1}]'::jsonb,34900,$3) RETURNING id`, [t, cycle, `com-${s}-${cycle}-${t.slice(0, 4)}`]);
    ids.inv = (await inv(ids.t, '2026-12')).rows[0].id;
    ids.inv2 = (await inv(ids.t, '2027-01')).rows[0].id;
    ids.r = (await admin.query(`INSERT INTO app.resellers (name, document, pix_key_type, pix_key_enc, pix_key_last4, default_commission_bp, created_by) VALUES ('Parceiro', lpad($1,11,'7'),'email','enc','.com',1000,$2) RETURNING id`, [s, ids.u])).rows[0].id;
  });
  afterAll(async () => {
    if (ids.t) {
      await admin.query(`DELETE FROM app.commission_entries WHERE reseller_id=$1`, [ids.r]);
      await admin.query(`DELETE FROM app.commission_transfers WHERE reseller_id=$1`, [ids.r]);
      await admin.query(`DELETE FROM app.reseller_tenants WHERE reseller_id=$1`, [ids.r]);
      await admin.query(`DELETE FROM app.resellers WHERE id=$1`, [ids.r]);
      await admin.query(`DELETE FROM app.platform_invoices WHERE tenant_id = ANY($1)`, [[ids.t, ids.t2]]);
      await admin.query(`DELETE FROM app.contracts WHERE tenant_id = ANY($1)`, [[ids.t, ids.t2]]);
      await admin.query(`DELETE FROM app.tenants WHERE id = ANY($1)`, [[ids.t, ids.t2]]);
      await admin.query(`DELETE FROM app.users WHERE id=$1`, [ids.u]);
    }
    await app?.end();
    await admin?.end();
  });

  it.each(TABLES)('o s3c_app não enxerga %s', async (table) => {
    await expect(app.query(`SELECT 1 FROM app.${table}`)).rejects.toThrow(/permission denied/);
  });

  it('um revendedor vigente por condomínio; vínculo encerrado exige motivo', async () => {
    await admin.query(`INSERT INTO app.reseller_tenants (reseller_id, tenant_id, commission_bp, created_by) VALUES ($1,$2,1000,$3)`, [ids.r, ids.t, ids.u]);
    await expect(admin.query(`INSERT INTO app.reseller_tenants (reseller_id, tenant_id, commission_bp, created_by) VALUES ($1,$2,500,$3)`, [ids.r, ids.t, ids.u])).rejects.toThrow(/duplicate|unique/);
    await expect(admin.query(`UPDATE app.reseller_tenants SET ended_on = current_date WHERE tenant_id=$1`, [ids.t])).rejects.toThrow(/check/);
    await expect(admin.query(`INSERT INTO app.reseller_tenants (reseller_id, tenant_id, commission_bp, created_by) VALUES ($1,$2,6000,$3)`, [ids.r, ids.t2, ids.u])).rejects.toThrow(/check/); // > 50%
  });

  it('uma comissão por fatura; valor positivo; a fatura precisa ser do mesmo condomínio', async () => {
    const e = (inv: string, t = ids.t, amount = 3490) => admin.query(`INSERT INTO app.commission_entries (tenant_id, invoice_id, reseller_id, base_cents, commission_bp, amount_cents) VALUES ($1,$2,$3,34900,1000,$4)`, [t, inv, ids.r, amount]);
    await e(ids.inv);
    await expect(e(ids.inv)).rejects.toThrow(/duplicate|unique/);
    await expect(e(ids.inv2, ids.t, 0)).rejects.toThrow(/check/);
    await expect(e(ids.inv2, ids.t2)).rejects.toThrow(/foreign key/);
  });

  it('repasse: um em aberto por revendedor; pago exige aprovação e protocolo; cancelado exige motivo', async () => {
    const tr = `INSERT INTO app.commission_transfers (reseller_id, amount_cents, entries_count, destination_name, destination_document, pix_key_last4, requested_by) VALUES ($1,5000,1,'Parceiro','x','.com',$2) RETURNING id`;
    ids.tr = (await admin.query(tr, [ids.r, ids.u])).rows[0].id;
    await expect(admin.query(tr, [ids.r, ids.u])).rejects.toThrow(/duplicate|unique/);
    await expect(admin.query(`UPDATE app.commission_transfers SET status='paid' WHERE id=$1`, [ids.tr])).rejects.toThrow(/check/);
    await expect(admin.query(`UPDATE app.commission_transfers SET status='cancelled', cancelled_at=now() WHERE id=$1`, [ids.tr])).rejects.toThrow(/check/);
    await admin.query(`UPDATE app.commission_transfers SET status='paid', approved_by=$2, approved_at=now(), executed_at=now(), provider_id='tr_1' WHERE id=$1`, [ids.tr, ids.u]);
    await admin.query(tr, [ids.r, ids.u]); // pago não ocupa a vaga de "em aberto"
    await expect(admin.query(`UPDATE app.commission_entries SET status='paid' WHERE invoice_id=$1`, [ids.inv])).rejects.toThrow(/check/); // sem repasse
  });

  it('NFS-e emitida exige número e data; número único', async () => {
    await expect(admin.query(`UPDATE app.platform_invoices SET nfse_status='authorized' WHERE id=$1`, [ids.inv])).rejects.toThrow(/check/);
    await admin.query(`UPDATE app.platform_invoices SET nfse_status='authorized', nfse_number='9${s}', nfse_issued_at=now() WHERE id=$1`, [ids.inv]);
    await expect(admin.query(`UPDATE app.platform_invoices SET nfse_status='authorized', nfse_number='9${s}', nfse_issued_at=now() WHERE id=$1`, [ids.inv2])).rejects.toThrow(/duplicate|unique/);
  });
});
