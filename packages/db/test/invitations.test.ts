/**
 * Convites de uso único e aceite (migração 0003, sprint S2).
 * Rodam contra um PostgreSQL real; sem as URLs de banco, são ignorados (rodam no CI).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const h = (v: string) => createHash('sha256').update(v).digest('hex');

describe.skipIf(!APP_URL || !ADMIN_URL)('convites (aceite atômico)', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-6) + Math.floor(Math.random() * 100);
  const ids = { tA: '', tB: '', inviter: '' };

  async function invite(token: string, email: string, opts: { tenant?: string; role?: string; hours?: number } = {}) {
    await admin.query(
      `INSERT INTO app.invitations (tenant_id, role, email, token_hash, expires_at, invited_by)
       VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5), $6)`,
      [opts.tenant ?? ids.tA, opts.role ?? 'owner', email, h(token), opts.hours ?? 72, ids.inviter],
    );
  }
  const accept = (token: string, sub: string, email: string) =>
    app.query('SELECT * FROM app.accept_invitation($1, $2, $3, $4, $5)', [h(token), sub, email, 'Pessoa', null]);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Conv A ' || $1, lpad($1, 14, '8'), 'active', 10),
       ('condominium','vertical','Conv B ' || $1, lpad($1, 14, '9'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    const u = await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Síndico') RETURNING id`, [`inv-${s}`]);
    ids.inviter = u.rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('aceite cria usuário e vínculo ativo; o convite não pode ser reusado', async () => {
    const email = `novo-${s}@x.com`;
    await invite(`tok1-${s}`, email);
    const r = await accept(`tok1-${s}`, `sub-novo-${s}`, email);
    expect(r.rows[0]).toMatchObject({ tenant_id: ids.tA, role: 'owner' });
    const m = await app.query('SELECT tenant_name, roles FROM app.resolve_identity($1)', [`sub-novo-${s}`]);
    expect(m.rows).toEqual([{ tenant_name: `Conv A ${s}`, roles: ['owner'] }]);
    await expect(accept(`tok1-${s}`, `sub-novo-${s}`, email)).rejects.toMatchObject({ code: 'S3002' });
  });

  it('convite expirado é recusado', async () => {
    const email = `exp-${s}@x.com`;
    await invite(`tok2-${s}`, email, { hours: -1 });
    await expect(accept(`tok2-${s}`, `sub-exp-${s}`, email)).rejects.toMatchObject({ code: 'S3003' });
  });

  it('e-mail diferente do convite é recusado', async () => {
    await invite(`tok3-${s}`, `certo-${s}@x.com`);
    await expect(accept(`tok3-${s}`, `sub-x-${s}`, `errado-${s}@x.com`)).rejects.toMatchObject({ code: 'S3001' });
  });

  it('conta existente de outra pessoa não é sequestrada', async () => {
    const email = `dono-${s}@x.com`;
    await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $2, 'Dono')`, [`sub-dono-${s}`, email]);
    await invite(`tok4-${s}`, email);
    await expect(accept(`tok4-${s}`, `sub-intruso-${s}`, email)).rejects.toMatchObject({ code: 'S3004' });
  });

  it('segundo convite no mesmo condomínio soma papéis; em outro condomínio cria novo vínculo', async () => {
    const email = `multi-${s}@x.com`;
    const sub = `sub-multi-${s}`;
    await invite(`tok5-${s}`, email, { role: 'owner' });
    await accept(`tok5-${s}`, sub, email);
    await invite(`tok6-${s}`, email, { role: 'council' });
    await accept(`tok6-${s}`, sub, email);
    await invite(`tok7-${s}`, email, { tenant: ids.tB, role: 'tenant_resident' });
    await accept(`tok7-${s}`, sub, email);
    const m = await app.query('SELECT tenant_id, roles FROM app.resolve_identity($1) ORDER BY tenant_name', [sub]);
    expect(m.rows).toEqual([
      { tenant_id: ids.tA, roles: ['council', 'owner'] },
      { tenant_id: ids.tB, roles: ['tenant_resident'] },
    ]);
  });

  it('aceites de termos ficam isolados por condomínio', async () => {
    await admin.query(`INSERT INTO app.consents (tenant_id, user_id, document, version) VALUES ($1, $2, 'terms', '1.0.0')`, [ids.tB, ids.inviter]);
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [ids.tA, ids.inviter]);
      const r = await app.query('SELECT tenant_id FROM app.consents');
      expect(r.rows.every((x) => x.tenant_id === ids.tA)).toBe(true);
      await expect(
        app.query(`INSERT INTO app.consents (tenant_id, user_id, document, version) VALUES ($1, $2, 'terms', '1.0.0')`, [ids.tB, ids.inviter]),
      ).rejects.toThrow(/row-level security/);
    } finally {
      await app.query('ROLLBACK');
    }
  });

  it('a API não lê convites de outro condomínio pela função de prévia sem o token', async () => {
    const r = await app.query('SELECT * FROM app.invitation_by_token($1)', [h('token-que-nao-existe')]);
    expect(r.rowCount).toBe(0);
  });
});
