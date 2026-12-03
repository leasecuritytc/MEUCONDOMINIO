/**
 * Canais dos avisos (migração 0014, M03 fase 2): isolamento por condomínio nas três tabelas, uma entrega por
 * aviso+pessoa+canal, motivo obrigatório para "não enviado", assinatura de push única, sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const TABLES = ['person_contact_prefs', 'push_subscriptions', 'notice_deliveries'];

describe.skipIf(!APP_URL || !ADMIN_URL)('canais dos avisos', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', u: '', pA: '', pB: '', nB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const delivery = (t: string, n: string, p: string, channel: string, status = 'queued', reason: string | null = null) =>
    `INSERT INTO app.notice_deliveries (tenant_id, notice_id, person_id, channel, status, skip_reason) VALUES ('${t}','${n}','${p}','${channel}','${status}',${reason ? `'${reason}'` : 'NULL'})`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Can A', lpad($1, 14, '1'), 'active', 10),
       ('condominium','vertical','Can B', lpad($1, 14, '2'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`can-${s}`])).rows[0].id;
    ids.pA = (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1,'Pessoa A') RETURNING id`, [ids.tA])).rows[0].id;
    ids.pB = (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1,'Pessoa B') RETURNING id`, [ids.tB])).rows[0].id;
    ids.nB = (await admin.query(`INSERT INTO app.notices (tenant_id, title, body_markdown, category, priority, audience, author_id) VALUES ($1,'Aviso de teste','Corpo do aviso de teste','general','normal','[{"kind":"all"}]'::jsonb,$2) RETURNING id`, [ids.tB, ids.u])).rows[0].id;
    await admin.query(`INSERT INTO app.person_contact_prefs (tenant_id, person_id, sms) VALUES ($1,$2,true)`, [ids.tB, ids.pB]);
    await admin.query(`INSERT INTO app.push_subscriptions (tenant_id, person_id, endpoint) VALUES ($1,$2,'mock://push/${s}')`, [ids.tB, ids.pB]);
    await admin.query(delivery(ids.tB, ids.nB, ids.pB, 'email'));
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it.each(TABLES)('RLS: %s só mostra as linhas do próprio condomínio', async (table) => {
    await asTenant(ids.tA, async () => {
      expect((await app.query(`SELECT 1 FROM app.${table}`)).rowCount).toBe(0);
    });
    await asTenant(ids.tB, async () => {
      expect((await app.query(`SELECT 1 FROM app.${table} WHERE tenant_id = $1`, [ids.tB])).rowCount).toBeGreaterThan(0);
    });
  });

  it('o condomínio A não escreve nem aponta para pessoa ou aviso do B', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(delivery(ids.tB, ids.nB, ids.pB, 'sms'))).rejects.toThrow(/row-level security/);
    });
    await expect(admin.query(delivery(ids.tA, ids.nB, ids.pA, 'sms'))).rejects.toThrow(/foreign key/);
    await expect(admin.query(`INSERT INTO app.person_contact_prefs (tenant_id, person_id, sms) VALUES ($1,$2,true)`, [ids.tA, ids.pB])).rejects.toThrow(/foreign key/);
  });

  it('uma entrega por aviso, pessoa e canal; canal e motivo precisam ser válidos', async () => {
    await expect(admin.query(delivery(ids.tB, ids.nB, ids.pB, 'email'))).rejects.toThrow(/duplicate|unique/);
    await expect(admin.query(delivery(ids.tB, ids.nB, ids.pB, 'telegram'))).rejects.toThrow(/check/);
    await expect(admin.query(delivery(ids.tB, ids.nB, ids.pB, 'sms', 'skipped'))).rejects.toThrow(/check/); // não enviado exige motivo
    await expect(admin.query(delivery(ids.tB, ids.nB, ids.pB, 'sms', 'queued', 'no_contact'))).rejects.toThrow(/check/); // motivo só em não enviado
    await admin.query(delivery(ids.tB, ids.nB, ids.pB, 'sms', 'skipped', 'no_entitlement'));
  });

  it('enviado exige data de envio; assinatura de push é única por condomínio', async () => {
    await expect(admin.query(`UPDATE app.notice_deliveries SET status='sent' WHERE notice_id=$1 AND channel='email'`, [ids.nB])).rejects.toThrow(/check/);
    await expect(admin.query(`INSERT INTO app.push_subscriptions (tenant_id, person_id, endpoint) VALUES ($1,$2,'mock://push/${s}')`, [ids.tB, ids.pB])).rejects.toThrow(/duplicate|unique/);
  });

  it('não apaga: nenhum DELETE concedido', async () => {
    for (const table of TABLES) {
      await asTenant(ids.tB, async () => {
        await expect(app.query(`DELETE FROM app.${table}`)).rejects.toThrow(/permission denied/);
      });
    }
  });
});
