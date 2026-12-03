/**
 * Relatórios sob solicitação (migração 0018, ADR-0022): isolamento das solicitações por condomínio,
 * documento gerado invisível à API do condomínio, imutável e sem exclusão.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const PLATFORM_URL = process.env.DATABASE_PLATFORM_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('relatórios sob solicitação', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', u: '', rA: '', rB: '', dB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const insertReq = (t: string) =>
    admin.query(`INSERT INTO app.report_requests (tenant_id, kind, purpose, period_from, period_to, requested_by) VALUES ($1, 'consultoria', 'Documento para a assembleia geral', '2026-01-01', '2026-06-30', $2) RETURNING id`, [t, ids.u]);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Rel A', lpad($1, 14, '5'), 'active', 10),
       ('condominium','vertical','Rel B', lpad($1, 14, '6'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Síndica') RETURNING id`, [`rel-${s}`])).rows[0].id;
    ids.rA = (await insertReq(ids.tA)).rows[0].id;
    ids.rB = (await insertReq(ids.tB)).rows[0].id;
    ids.dB = (
      await admin.query(
        `INSERT INTO app.report_documents (tenant_id, request_id, kind, period_from, period_to, content, content_sha256, generated_by)
         VALUES ($1, $2, 'consultoria', '2026-01-01', '2026-06-30', '{"version":1}', repeat('a', 64), $3) RETURNING id`,
        [ids.tB, ids.rB, ids.u],
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('RLS: o condomínio A não vê as solicitações do B', async () => {
    await asTenant(ids.tA, async () => {
      const r = await app.query(`SELECT id FROM app.report_requests`);
      expect(r.rows.map((x) => x.id)).toEqual([ids.rA]);
    });
  });

  it('RLS: o condomínio A não grava solicitação em nome do B', async () => {
    await asTenant(ids.tA, async () => {
      await expect(
        app.query(`INSERT INTO app.report_requests (tenant_id, kind, purpose, period_from, period_to, requested_by) VALUES ($1, 'financeiro', 'Tentativa de gravar no outro', '2026-01-01', '2026-01-31', $2)`, [ids.tB, ids.u]),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it('o condomínio só altera a situação (cancelar), não o pedido em si', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(`UPDATE app.report_requests SET kind = 'financeiro' WHERE id = $1`, [ids.rA])).rejects.toThrow(/permission denied/);
    });
    await asTenant(ids.tA, async () => {
      await app.query(`UPDATE app.report_requests SET status = 'cancelled', closed_at = now(), close_note = 'Não precisamos mais' WHERE id = $1`, [ids.rA]);
    });
  });

  it('o documento gerado é invisível para a API do condomínio, mesmo no próprio condomínio', async () => {
    await asTenant(ids.tB, async () => {
      await expect(app.query(`SELECT * FROM app.report_documents`)).rejects.toThrow(/permission denied/);
    });
  });

  it('encerramento exige data e nota; período inválido é recusado', async () => {
    await expect(admin.query(`UPDATE app.report_requests SET status = 'delivered' WHERE id = $1`, [ids.rB])).rejects.toThrow(/check constraint/);
    await expect(
      admin.query(`INSERT INTO app.report_requests (tenant_id, kind, purpose, period_from, period_to, requested_by) VALUES ($1, 'financeiro', 'Período invertido de teste', '2026-02-01', '2026-01-01', $2)`, [ids.tA, ids.u]),
    ).rejects.toThrow(/check constraint/);
  });

  it('documento não pode apontar para solicitação de outro condomínio', async () => {
    await expect(
      admin.query(
        `INSERT INTO app.report_documents (tenant_id, request_id, kind, period_from, period_to, content, content_sha256, generated_by)
         VALUES ($1, $2, 'financeiro', '2026-01-01', '2026-01-31', '{}', repeat('b', 64), $3)`,
        [ids.tA, ids.rB, ids.u],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  describe.skipIf(!PLATFORM_URL)('pela conexão da plataforma', () => {
    let platform: pg.Client;
    beforeAll(async () => {
      platform = new pg.Client({ connectionString: PLATFORM_URL });
      await platform.connect();
    });
    afterAll(async () => {
      await platform?.end();
    });

    it('o superadmin lê o documento, mas não altera nem apaga (imutável)', async () => {
      expect((await platform.query(`SELECT id FROM app.report_documents WHERE id = $1`, [ids.dB])).rowCount).toBe(1);
      await expect(platform.query(`UPDATE app.report_documents SET content = '{}' WHERE id = $1`, [ids.dB])).rejects.toThrow(/permission denied/);
      await expect(platform.query(`DELETE FROM app.report_documents WHERE id = $1`, [ids.dB])).rejects.toThrow(/permission denied/);
      await expect(platform.query(`DELETE FROM app.report_requests WHERE id = $1`, [ids.rB])).rejects.toThrow(/permission denied/);
    });
  });
});
