/**
 * Testes de isolamento entre condomínios (RLS) e de imutabilidade da auditoria.
 * Rodam contra um PostgreSQL real com as migrações aplicadas.
 * Sem DATABASE_URL/DATABASE_ADMIN_URL definidos, são ignorados (rodam no CI).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { canonicalJSON, computeAuditHash, verifyChain, GENESIS_HASH } from '@s3c/contracts/audit';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const PLATFORM_URL = process.env.DATABASE_PLATFORM_URL;
const enabled = Boolean(APP_URL && ADMIN_URL);

describe.skipIf(!enabled)('isolamento entre condomínios (RLS)', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const ids = { tA: '', tB: '', uA: '', uB: '' };

  async function asTenant<T>(tenantId: string, userId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, userId]);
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
    const suffix = Date.now().toString().slice(-6);
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Condomínio A', '11222333' || $1, 'active', 100),
       ('condominium','horizontal','Condomínio B', '44555666' || $1, 'active', 50)
       RETURNING id`,
      [suffix],
    );
    ids.tA = t.rows[0].id;
    ids.tB = t.rows[1].id;
    const u = await admin.query(
      `INSERT INTO app.users (idp_subject, email, display_name) VALUES
       ('sub-a-' || $1, 'a' || $1 || '@exemplo.com', 'Síndico A'),
       ('sub-b-' || $1, 'b' || $1 || '@exemplo.com', 'Síndico B')
       RETURNING id`,
      [suffix],
    );
    ids.uA = u.rows[0].id;
    ids.uB = u.rows[1].id;
    await admin.query(
      `INSERT INTO app.memberships (tenant_id, user_id, roles, status) VALUES
       ($1, $2, '{syndic}', 'active'), ($3, $4, '{syndic}', 'active')`,
      [ids.tA, ids.uA, ids.tB, ids.uB],
    );
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('sem tenant definido, a API não vê nenhum condomínio', async () => {
    const r = await app.query('SELECT id FROM app.tenants');
    expect(r.rowCount).toBe(0);
  });

  it('condomínio A não lê dados do condomínio B', async () => {
    await asTenant(ids.tA, ids.uA, async () => {
      const tenants = await app.query('SELECT id FROM app.tenants');
      expect(tenants.rows.map((r) => r.id)).toEqual([ids.tA]);
      const members = await app.query('SELECT tenant_id FROM app.memberships');
      expect(members.rows.every((r) => r.tenant_id === ids.tA)).toBe(true);
      const users = await app.query('SELECT id FROM app.users WHERE id = $1', [ids.uB]);
      expect(users.rowCount).toBe(0);
    });
  });

  it('condomínio A não consegue gravar dados no condomínio B', async () => {
    await asTenant(ids.tA, ids.uA, async () => {
      await expect(
        app.query(`INSERT INTO app.memberships (tenant_id, user_id, roles) VALUES ($1, $2, '{owner}')`, [ids.tB, ids.uA]),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it('a API não lê a auditoria, só grava pela função audit.append', async () => {
    await expect(app.query('SELECT * FROM audit.audit_log LIMIT 1')).rejects.toThrow(/permission denied/);
    await expect(app.query('DELETE FROM audit.audit_log')).rejects.toThrow(/permission denied/);
    const payload = { action: 'test.write', tenantId: ids.tA };
    const r = await app.query('SELECT audit.append($1, $2, $3) AS hash', [`tenant:${ids.tA}`, ids.tA, canonicalJSON(payload)]);
    expect(r.rows[0].hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it.skipIf(!PLATFORM_URL)('superadmin lê a auditoria e a cadeia confere com o cálculo em TypeScript', async () => {
    const chain = `tenant:${ids.tA}`;
    for (let i = 0; i < 3; i++) {
      await app.query('SELECT audit.append($1, $2, $3)', [chain, ids.tA, canonicalJSON({ action: 'x', i })]);
    }
    const platform = new pg.Client({ connectionString: PLATFORM_URL });
    await platform.connect();
    try {
      const rows = (
        await platform.query('SELECT seq, payload_text, prev_hash, hash FROM audit.audit_log WHERE chain = $1 ORDER BY seq', [chain])
      ).rows;
      const links = rows.map((r) => ({ seq: Number(r.seq), payload: JSON.parse(r.payload_text), prevHash: r.prev_hash, hash: r.hash }));
      expect(links[0]!.prevHash).toBe(GENESIS_HASH);
      expect(verifyChain(links)).toBeNull();
      expect(computeAuditHash(links[0]!.prevHash, links[0]!.payload)).toBe(links[0]!.hash);
    } finally {
      await platform.end();
    }
  });
});
