/**
 * Identidade visual por condomínio (migração 0023): isolamento por condomínio, leitura sem escrita
 * para o papel da aplicação e coerência do logo.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('identidade visual por condomínio', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', uA: '' };
  const sha = 'b'.repeat(64);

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
       ('condominium','vertical','Marca A', lpad($1, 14, '5'), 'active', 10),
       ('condominium','vertical','Marca B', lpad($1, 14, '6'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.uA = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`marca-${s}`])).rows[0].id;
    await admin.query(
      `INSERT INTO app.tenant_branding (tenant_id, primary_color, secondary_color, accent_color, logo_mime, logo_bytes, logo_sha256, logo_alt)
       VALUES ($1, '#1D4ED8', '#0F172A', '#B45309', 'image/png', '\\x89504e47'::bytea, $2, 'Logo do B'),
              ($3, '#0B5D3A', '#0B2E1B', '#936826', NULL, NULL, NULL, NULL)`,
      [ids.tB, sha, ids.tA],
    );
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('cada condomínio só lê a própria identidade', async () => {
    await asTenant(ids.tA, async () => {
      const r = await app.query('SELECT tenant_id FROM app.tenant_branding');
      expect(r.rows.map((x) => x.tenant_id)).toEqual([ids.tA]);
    });
  });

  it('o papel da aplicação não grava (só o superadmin, pela conexão da plataforma)', async () => {
    await asTenant(ids.tA, () => expect(app.query(`UPDATE app.tenant_branding SET primary_color = '#000000'`)).rejects.toThrow(/permission denied/));
    await asTenant(ids.tA, () =>
      expect(app.query(`INSERT INTO app.tenant_branding (tenant_id, primary_color, secondary_color, accent_color) VALUES ($1, '#000000', '#000000', '#000000')`, [ids.tA])).rejects.toThrow(/permission denied/),
    );
    await asTenant(ids.tA, () => expect(app.query('DELETE FROM app.tenant_branding')).rejects.toThrow(/permission denied/));
    expect((await admin.query('SELECT primary_color FROM app.tenant_branding WHERE tenant_id = $1', [ids.tB])).rows[0].primary_color).toBe('#1D4ED8');
  });

  it('cor, logo e padrão coerentes', async () => {
    await expect(admin.query(`UPDATE app.tenant_branding SET primary_color = '#1d4ed8' WHERE tenant_id = $1`, [ids.tB])).rejects.toThrow(/check constraint/);
    await expect(admin.query(`UPDATE app.tenant_branding SET logo_alt = NULL WHERE tenant_id = $1`, [ids.tB])).rejects.toThrow(/check constraint/);
    await expect(admin.query(`UPDATE app.tenant_branding SET logo_mime = 'image/gif' WHERE tenant_id = $1`, [ids.tB])).rejects.toThrow(/check constraint/);
    await expect(admin.query(`UPDATE app.tenant_branding SET is_default = true WHERE tenant_id = $1`, [ids.tB])).rejects.toThrow(/check constraint/);
  });
});
