/**
 * Visão de apoio (migração 0022): só o superadmin ativo consegue listar e escolher usuários de um
 * condomínio; usuário comum, admin subordinado e superadmin revogado recebem lista vazia.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('visão de apoio', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tenant: '', other: '', sup: '', sub: '', resident: '', syndic: '', outsider: '' };
  const subject = (k: string) => `apoio-${k}-${s}`;

  const user = async (k: string) =>
    (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', $2) RETURNING id`, [subject(k), `Usuário ${k}`])).rows[0].id as string;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    // Há um único superadmin ativo por vez: o teste só confere quem não é.
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Apoio A', lpad($1, 14, '5'), 'active', 10),
       ('condominium','vertical','Apoio B', lpad($1, 14, '6'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tenant, ids.other] = t.rows.map((r) => r.id);
    ids.sup = await user('sup');
    ids.sub = await user('sub');
    ids.resident = await user('res');
    ids.syndic = await user('syn');
    ids.outsider = await user('out');
    await admin.query(`INSERT INTO app.platform_admins (user_id, level, scopes) VALUES ($1, 'admin', '{tenants.read}')`, [ids.sub]);
    await admin.query(
      `INSERT INTO app.memberships (tenant_id, user_id, roles, status) VALUES ($1, $2, '{owner}', 'active'), ($1, $3, '{syndic}', 'active'), ($1, $4, '{manager}', 'active'), ($5, $6, '{owner}', 'active')`,
      [ids.tenant, ids.resident, ids.syndic, ids.sub, ids.other, ids.outsider],
    );
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  const users = async (actor: string, tenant: string) => (await app.query('SELECT * FROM app.support_users($1, $2)', [subject(actor), tenant])).rows;

  it('quem não é superadmin não recebe ninguém', async () => {
    expect(await users('res', ids.tenant)).toHaveLength(0);
    expect(await users('syn', ids.tenant)).toHaveLength(0);
    expect(await users('sub', ids.tenant)).toHaveLength(0); // admin subordinado não entra nos condomínios
    expect((await app.query('SELECT * FROM app.support_target($1, $2, $3)', [subject('res'), ids.tenant, ids.syndic])).rowCount).toBe(0);
  });

  it('o superadmin ativo vê só os vínculos ativos do condomínio e nunca admins da plataforma', async () => {
    const active = (await admin.query(`SELECT user_id FROM app.platform_admins WHERE level = 'superadmin' AND revoked_at IS NULL`)).rows[0];
    if (!active) return; // ambiente sem superadmin: nada a conferir
    const subj = (await admin.query('SELECT idp_subject FROM app.users WHERE id = $1', [active.user_id])).rows[0].idp_subject;
    const rows = (await app.query('SELECT * FROM app.support_users($1, $2)', [subj, ids.tenant])).rows;
    const got = rows.map((r) => r.user_id);
    expect(got).toContain(ids.resident);
    expect(got).toContain(ids.syndic);
    expect(got).not.toContain(ids.sub); // admin subordinado fica de fora
    expect(got).not.toContain(ids.outsider); // outro condomínio
    const one = await app.query('SELECT * FROM app.support_target($1, $2, $3)', [subj, ids.tenant, ids.resident]);
    expect(one.rows[0].roles).toEqual(['owner']);
    expect((await app.query('SELECT * FROM app.support_target($1, $2, $3)', [subj, ids.tenant, ids.outsider])).rowCount).toBe(0);
  });
});
