/**
 * Ficha do imóvel (migração 0019): a ficha é da plataforma e invisível ao s3c_app; o acesso público
 * passa só pelas funções com o hash do token; áreas comuns isoladas por condomínio; nada é apagado.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const h = (v: string) => createHash('sha256').update(v).digest('hex');

describe.skipIf(!APP_URL || !ADMIN_URL)('ficha do imóvel', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7) + Math.floor(Math.random() * 100);
  const ids = { tA: '', tB: '', u: '', areaB: '' };

  async function intake(token: string, opts: { days?: number; status?: string } = {}): Promise<string> {
    const r = await admin.query(
      `INSERT INTO app.property_intakes (token_hash, label, expires_at, created_by, status, submitted_at)
       VALUES ($1, 'Ficha ' || $2, now() + make_interval(days => $3), $4, $5, CASE WHEN $5 IN ('submitted','approved') THEN now() END) RETURNING id`,
      [h(token), s, opts.days ?? 7, ids.u, opts.status ?? 'open'],
    );
    return r.rows[0].id;
  }

  async function noTenant<T>(fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', '', true)");
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }

  const addFile = (token: string, intakeId: string, fileId = randomUUID(), max = 12) =>
    app.query('SELECT app.intake_public_add_file($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
      h(token),
      fileId,
      'floor_plan',
      'planta.pdf',
      'application/pdf',
      1000,
      'a'.repeat(64),
      `intakes/${intakeId}/${fileId}.pdf`,
      max,
    ]);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Ficha A', lpad($1, 14, '3'), 'active', 10),
       ('condominium','vertical','Ficha B', lpad($1, 14, '4'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Admin') RETURNING id`, [`ficha-${s}`])).rows[0].id;
    ids.areaB = (await admin.query(`INSERT INTO app.common_areas (tenant_id, kind, name) VALUES ($1, 'gym', 'Academia') RETURNING id`, [ids.tB])).rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('o s3c_app não lê nem grava fichas e anexos diretamente', async () => {
    await expect(app.query('SELECT id FROM app.property_intakes LIMIT 1')).rejects.toThrow(/permission denied/);
    await expect(app.query('SELECT id FROM app.property_intake_files LIMIT 1')).rejects.toThrow(/permission denied/);
  });

  it('pelo token: lê, salva rascunho e envia; depois de enviada não aceita edição', async () => {
    const tok = `tok-ok-${s}`;
    await intake(tok);
    await noTenant(async () => {
      const g = await app.query('SELECT status, data FROM app.intake_public_get($1)', [h(tok)]);
      expect(g.rows[0]).toMatchObject({ status: 'open', data: {} });
      await app.query('SELECT * FROM app.intake_public_save($1, $2, 2::smallint)', [h(tok), JSON.stringify({ identification: { legalName: 'Res' } })]);
      await app.query('SELECT * FROM app.intake_public_submit($1, $2, $3, $4, $5)', [h(tok), JSON.stringify({ identification: { legalName: 'Res' } }), '10.0.0.1', 'vitest', '1.0.0']);
      await expect(app.query('SELECT * FROM app.intake_public_save($1, $2, 1::smallint)', [h(tok), '{}'])).rejects.toMatchObject({ code: 'S4002' });
    });
  });

  it('token desconhecido ou revogado é recusado; link expirado só lê', async () => {
    const rev = `tok-rev-${s}`;
    await intake(rev, { status: 'revoked' });
    const exp = `tok-exp-${s}`;
    await intake(exp, { days: -1 });
    await noTenant(async () => {
      await app.query('SAVEPOINT a');
      await expect(app.query('SELECT * FROM app.intake_public_get($1)', [h(`nao-existe-${s}`)])).rejects.toMatchObject({ code: 'S4001' });
      await app.query('ROLLBACK TO SAVEPOINT a');
      await expect(app.query('SELECT * FROM app.intake_public_get($1)', [h(rev)])).rejects.toMatchObject({ code: 'S4001' });
      await app.query('ROLLBACK TO SAVEPOINT a');
      expect((await app.query('SELECT status FROM app.intake_public_get($1)', [h(exp)])).rows[0].status).toBe('open');
      await expect(app.query('SELECT * FROM app.intake_public_save($1, $2, 1::smallint)', [h(exp), '{}'])).rejects.toMatchObject({ code: 'S4003' });
    });
  });

  it('anexos: limite por ficha, chave presa à ficha e remoção só encerra', async () => {
    const tok = `tok-file-${s}`;
    const other = `tok-file2-${s}`;
    const id = await intake(tok);
    const otherId = await intake(other);
    await noTenant(async () => {
      const f1 = randomUUID();
      await addFile(tok, id, f1, 1);
      await app.query('SAVEPOINT a');
      await expect(addFile(tok, id, randomUUID(), 1)).rejects.toMatchObject({ code: 'S4004' });
      await app.query('ROLLBACK TO SAVEPOINT a');
      // Chave de armazenamento apontando para a pasta de outra ficha.
      await expect(addFile(tok, otherId)).rejects.toMatchObject({ code: 'S4001' });
      await app.query('ROLLBACK TO SAVEPOINT a');
      // Outra ficha não encerra anexo desta.
      await expect(app.query('SELECT app.intake_public_end_file($1, $2)', [h(other), f1])).rejects.toMatchObject({ code: 'S4001' });
      await app.query('ROLLBACK TO SAVEPOINT a');
      await app.query('SELECT app.intake_public_end_file($1, $2)', [h(tok), f1]);
      expect((await app.query('SELECT * FROM app.intake_public_files($1)', [h(tok)])).rowCount).toBe(0);
    });
  });

  it('áreas comuns: A não vê nem altera as de B; sem DELETE', async () => {
    await asTenant(ids.tA, async () => {
      expect((await app.query('SELECT id FROM app.common_areas WHERE id = $1', [ids.areaB])).rowCount).toBe(0);
      expect((await app.query(`UPDATE app.common_areas SET name = 'x' WHERE id = $1`, [ids.areaB])).rowCount).toBe(0);
      await app.query('SAVEPOINT a');
      await expect(app.query(`INSERT INTO app.common_areas (tenant_id, kind, name) VALUES ($1, 'gym', 'Academia')`, [ids.tB])).rejects.toThrow(/row-level security/);
      await app.query('ROLLBACK TO SAVEPOINT a');
      await expect(app.query('DELETE FROM app.common_areas WHERE id = $1', [ids.areaB])).rejects.toThrow(/permission denied/);
    });
    await asTenant(ids.tB, async () => {
      expect((await app.query('SELECT name FROM app.common_areas WHERE id = $1', [ids.areaB])).rows[0].name).toBe('Academia');
    });
  });
});
