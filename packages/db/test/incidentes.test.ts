/**
 * Incidentes de segurança (migração 0015, LGPD art. 48): isolamento por condomínio, número único por condomínio,
 * avaliação obrigatória antes de comunicar, prazo obrigatório se o risco é relevante, encerramento com motivo, sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const TABLES = ['security_incidents', 'security_incident_events'];

describe.skipIf(!APP_URL || !ADMIN_URL)('incidentes de segurança', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', u: '', iB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.u]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const incident = (t: string, n: number, extra = '') =>
    `INSERT INTO app.security_incidents (tenant_id, number, title, description, aware_at, nature, data_categories, subjects, containment, created_by ${extra ? ',' + extra.split('|')[0] : ''})
     VALUES ('${t}', ${n}, 'Incidente de teste', 'Planilha enviada ao grupo errado por engano.', now(), '{confidentiality}', '{financial}', '{residents}', 'Mensagem apagada.', '${ids.u}' ${extra ? ',' + extra.split('|')[1] : ''}) RETURNING id`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Inc A', lpad($1, 14, '3'), 'active', 10),
       ('condominium','vertical','Inc B', lpad($1, 14, '4'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`inc-${s}`])).rows[0].id;
    ids.iB = (await admin.query(incident(ids.tB, 1))).rows[0].id;
    await admin.query(`INSERT INTO app.security_incident_events (tenant_id, incident_id, kind, text, created_by) VALUES ($1,$2,'created','Registrado',$3)`, [ids.tB, ids.iB, ids.u]);
  });
  afterAll(async () => {
    if (ids.tA) {
      await admin?.query(`DELETE FROM app.security_incident_events WHERE tenant_id = ANY($1)`, [[ids.tA, ids.tB]]);
      await admin?.query(`DELETE FROM app.security_incidents WHERE tenant_id = ANY($1)`, [[ids.tA, ids.tB]]);
      await admin?.query(`DELETE FROM app.tenants WHERE id = ANY($1)`, [[ids.tA, ids.tB]]);
      await admin?.query(`DELETE FROM app.users WHERE id = $1`, [ids.u]);
    }
    await app?.end();
    await admin?.end();
  });

  it.each(TABLES)('RLS: %s só mostra as linhas do próprio condomínio', async (table) => {
    await asTenant(ids.tA, async () => expect((await app.query(`SELECT 1 FROM app.${table}`)).rowCount).toBe(0));
    await asTenant(ids.tB, async () => expect((await app.query(`SELECT 1 FROM app.${table} WHERE tenant_id=$1`, [ids.tB])).rowCount).toBeGreaterThan(0));
  });

  it('o condomínio A não escreve no B nem aponta para incidente do B', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query(incident(ids.tB, 2))).rejects.toThrow(/row-level security/);
    });
    await expect(admin.query(`INSERT INTO app.security_incident_events (tenant_id, incident_id, kind, text, created_by) VALUES ($1,$2,'note','Oi',$3)`, [ids.tA, ids.iB, ids.u])).rejects.toThrow(/foreign key/);
  });

  it('número único por condomínio; categorias válidas', async () => {
    await expect(admin.query(incident(ids.tB, 1))).rejects.toThrow(/duplicate|unique/);
    await expect(admin.query(incident(ids.tA, 1).replace('{financial}', '{astrologia}'))).rejects.toThrow(/check/);
    await admin.query(incident(ids.tA, 1)); // outro condomínio pode ter o nº 1
  });

  it('avaliação obrigatória fora do estado aberto; risco relevante exige prazo', async () => {
    await expect(admin.query(`UPDATE app.security_incidents SET status='assessed' WHERE id=$1`, [ids.iB])).rejects.toThrow(/check/);
    await expect(
      admin.query(`UPDATE app.security_incidents SET status='assessed', risk_level='high', relevant_risk=true, justification='Dados financeiros de todos os moradores.' WHERE id=$1`, [ids.iB]),
    ).rejects.toThrow(/check/);
    await admin.query(`UPDATE app.security_incidents SET status='assessed', risk_level='high', relevant_risk=true, justification='Dados financeiros de todos os moradores.', deadline_at=now()+interval '3 days' WHERE id=$1`, [ids.iB]);
  });

  it('protocolo e data da ANPD andam juntos; encerrar exige data e motivo', async () => {
    await expect(admin.query(`UPDATE app.security_incidents SET anpd_protocol='123' WHERE id=$1`, [ids.iB])).rejects.toThrow(/check/);
    await expect(admin.query(`UPDATE app.security_incidents SET status='closed' WHERE id=$1`, [ids.iB])).rejects.toThrow(/check/);
    await expect(admin.query(`UPDATE app.security_incidents SET closed_at=now(), closure_reason='Encerrado após a apuração.' WHERE id=$1`, [ids.iB])).rejects.toThrow(/check/); // data sem status
    await admin.query(`UPDATE app.security_incidents SET status='closed', closed_at=now(), closure_reason='Encerrado após a apuração.' WHERE id=$1`, [ids.iB]);
  });

  it('não apaga: nenhum DELETE concedido; evento não é alterado', async () => {
    for (const table of TABLES) {
      await asTenant(ids.tB, async () => {
        await expect(app.query(`DELETE FROM app.${table}`)).rejects.toThrow(/permission denied/);
      });
    }
    await asTenant(ids.tB, async () => {
      await expect(app.query(`UPDATE app.security_incident_events SET text='x'`)).rejects.toThrow(/permission denied/);
    });
  });
});
