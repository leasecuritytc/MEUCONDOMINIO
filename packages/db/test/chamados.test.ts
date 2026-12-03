/**
 * Chamados (migração 0008, M04): isolamento por condomínio nas quatro tabelas, FKs compostas,
 * regras do tipo/estado, histórico imutável e sem DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('chamados', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', uA: '', unitA1: '', unitA2: '', unitB: '', ticketA: '', ticketB: '', msgB: '', sancB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.uA]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const ticket = (tenant: string, extra = '', vals = '') =>
    `INSERT INTO app.tickets (tenant_id, type, category, title, description, reporter_user_id, sla_due_at ${extra})
     VALUES ('${tenant}', 'incident', 'Elétrica', 'Lâmpada queimada', 'A lâmpada do corredor queimou.', '${ids.uA}', now() + interval '3 days' ${vals}) RETURNING id`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Chamados A', lpad($1, 14, '7'), 'active', 10),
       ('condominium','vertical','Chamados B', lpad($1, 14, '8'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.uA = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`chamados-${s}`])).rows[0].id;
    const unit = async (tenant: string, code: string) => (await admin.query(`INSERT INTO app.units (tenant_id, code, kind) VALUES ($1, $2, 'apartment') RETURNING id`, [tenant, code])).rows[0].id;
    ids.unitA1 = await unit(ids.tA, '1');
    ids.unitA2 = await unit(ids.tA, '2');
    ids.unitB = await unit(ids.tB, '1');
    ids.ticketA = (await admin.query(ticket(ids.tA))).rows[0].id;
    ids.ticketB = (await admin.query(ticket(ids.tB))).rows[0].id;
    ids.msgB = (await admin.query(`INSERT INTO app.ticket_messages (tenant_id, ticket_id, author_user_id, author_side, audience, body) VALUES ($1,$2,$3,'reporter','reporter','Oi') RETURNING id`, [ids.tB, ids.ticketB, ids.uA])).rows[0].id;
    await admin.query(`INSERT INTO app.ticket_events (tenant_id, ticket_id, kind) VALUES ($1,$2,'created')`, [ids.tB, ids.ticketB]);
    ids.sancB = (
      await admin.query(
        `INSERT INTO app.ticket_sanctions (tenant_id, ticket_id, level, rule_article, summary, defense_deadline, created_by) VALUES ($1,$2,'informal_notice','Art. 1','Resumo do fato aprovado.', current_date + 5, $3) RETURNING id`,
        [ids.tB, ids.ticketB, ids.uA],
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('A não vê nem altera chamados, mensagens, eventos e sanções de B', async () => {
    await asTenant(ids.tA, async () => {
      for (const [t, col, id] of [['tickets', 'id', ids.ticketB], ['ticket_messages', 'ticket_id', ids.ticketB], ['ticket_events', 'ticket_id', ids.ticketB], ['ticket_sanctions', 'ticket_id', ids.ticketB]] as const) {
        expect((await app.query(`SELECT 1 FROM app.${t} WHERE ${col} = $1`, [id])).rowCount).toBe(0);
      }
      expect((await app.query(`UPDATE app.tickets SET status = 'closed' WHERE id = $1`, [ids.ticketB])).rowCount).toBe(0);
      expect((await app.query(`UPDATE app.ticket_sanctions SET decision = 'revoked', decided_at = now() WHERE id = $1`, [ids.sancB])).rowCount).toBe(0);
    });
    expect((await admin.query('SELECT status FROM app.tickets WHERE id = $1', [ids.ticketB])).rows[0].status).toBe('open');
  });

  it('A não grava em B (RLS) nem aponta para registro de B (FK composta)', async () => {
    await asTenant(ids.tA, () => expect(app.query(ticket(ids.tB))).rejects.toThrow(/row-level security/));
    await asTenant(ids.tA, () => expect(app.query(`INSERT INTO app.ticket_messages (tenant_id, ticket_id, author_user_id, author_side, audience, body) VALUES ($1,$2,$3,'reporter','reporter','x')`, [ids.tA, ids.ticketB, ids.uA])).rejects.toThrow(/foreign key/));
    await asTenant(ids.tA, () => expect(app.query(ticket(ids.tA, ', reporter_unit_id', `, '${ids.unitB}'`))).rejects.toThrow(/foreign key/));
  });

  it('sem DELETE e sem alterar mensagens e eventos (histórico imutável)', async () => {
    await asTenant(ids.tB, () => expect(app.query('DELETE FROM app.tickets WHERE id = $1', [ids.ticketB])).rejects.toThrow(/permission denied/));
    await asTenant(ids.tB, () => expect(app.query(`UPDATE app.ticket_messages SET body = 'editada' WHERE id = $1`, [ids.msgB])).rejects.toThrow(/permission denied/));
    await asTenant(ids.tB, () => expect(app.query(`UPDATE app.ticket_events SET note = 'x' WHERE ticket_id = $1`, [ids.ticketB])).rejects.toThrow(/permission denied/));
    await asTenant(ids.tB, () => expect(app.query('DELETE FROM app.ticket_messages WHERE id = $1', [ids.msgB])).rejects.toThrow(/permission denied/));
  });

  it('reclamação contra unidade: unidade reclamada obrigatória e diferente da do autor', async () => {
    const nb = (cols: string, vals: string) => `INSERT INTO app.tickets (tenant_id, type, category, title, description, reporter_user_id, sla_due_at ${cols}) VALUES ('${ids.tA}', 'complaint_neighbor', 'Barulho', 'Música alta', 'Música alta de madrugada.', '${ids.uA}', now() ${vals})`;
    await asTenant(ids.tA, () => expect(app.query(nb('', ''))).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, () => expect(app.query(nb(', respondent_unit_id', `, '${ids.unitA2}'`))).rejects.toThrow(/check constraint/)); // sem unidade do autor
    await asTenant(ids.tA, () => expect(app.query(nb(', respondent_unit_id, reporter_unit_id', `, '${ids.unitA1}', '${ids.unitA1}'`))).rejects.toThrow(/check constraint/)); // própria unidade
    await asTenant(ids.tA, async () => {
      await app.query(nb(', respondent_unit_id, reporter_unit_id', `, '${ids.unitA2}', '${ids.unitA1}'`));
    });
  });

  it('regras de estado e conteúdo', async () => {
    await asTenant(ids.tA, () => expect(app.query(ticket(ids.tA, ', status', `, 'dismissed'`))).rejects.toThrow(/check constraint/)); // arquivado sem motivo
    await asTenant(ids.tA, () => expect(app.query(ticket(ids.tA, ', status', `, 'resolved'`))).rejects.toThrow(/check constraint/)); // resolvido sem data
    await asTenant(ids.tA, () => expect(app.query(ticket(ids.tA, ', anonymous', `, true`))).rejects.toThrow(/check constraint/)); // só sugestão
    await asTenant(ids.tA, () => expect(app.query(ticket(ids.tA, ', priority', `, 'urgente'`))).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, () => expect(app.query(ticket(ids.tA, ', rating', `, 6`))).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, () => expect(app.query(`UPDATE app.tickets SET title = 'Oi' WHERE id = $1`, [ids.ticketA])).rejects.toThrow(/check constraint/));
  });

  it('sanção: multa exige valor; defesa e decisão andam com a data; cobrança só de multa mantida', async () => {
    const ins = (cols: string, vals: string) =>
      app.query(`INSERT INTO app.ticket_sanctions (tenant_id, ticket_id, level, rule_article, summary, defense_deadline, created_by ${cols}) VALUES ($1,$2,'formal_warning','Art. 2','Resumo aprovado do fato.', current_date + 5, $3 ${vals})`, [ids.tB, ids.ticketB, ids.uA]);
    await asTenant(ids.tB, () => expect(app.query(`INSERT INTO app.ticket_sanctions (tenant_id, ticket_id, level, rule_article, summary, defense_deadline, created_by) VALUES ($1,$2,'fine','Art. 2','Resumo aprovado do fato.', current_date + 5, $3)`, [ids.tB, ids.ticketB, ids.uA])).rejects.toThrow(/check constraint/));
    await asTenant(ids.tB, () => expect(ins(', fine_cents', ', 5000')).rejects.toThrow(/check constraint/)); // valor sem multa
    await asTenant(ids.tB, () => expect(ins(', defense_text', `, 'Minha defesa completa'`)).rejects.toThrow(/check constraint/)); // texto sem data
    await asTenant(ids.tB, () => expect(ins(', billing_status', `, 'pending_billing'`)).rejects.toThrow(/check constraint/)); // cobrança de não-multa
    await asTenant(ids.tB, async () => {
      await app.query(`INSERT INTO app.ticket_sanctions (tenant_id, ticket_id, level, rule_article, summary, fine_cents, defense_deadline, decision, decided_at, billing_status, created_by)
        VALUES ($1,$2,'fine','Art. 3','Resumo aprovado da multa.', 25000, current_date, 'upheld', now(), 'pending_billing', $3)`, [ids.tB, ids.ticketB, ids.uA]);
    });
  });

  it('mensagem: quem não é gestão só escreve no próprio canal', async () => {
    const msg = (side: string, aud: string) => app.query(`INSERT INTO app.ticket_messages (tenant_id, ticket_id, author_user_id, author_side, audience, body) VALUES ($1,$2,$3,$4,$5,'texto')`, [ids.tB, ids.ticketB, ids.uA, side, aud]);
    await asTenant(ids.tB, () => expect(msg('reporter', 'internal')).rejects.toThrow(/check constraint/));
    await asTenant(ids.tB, () => expect(msg('respondent', 'reporter')).rejects.toThrow(/check constraint/));
    await asTenant(ids.tB, async () => { await msg('management', 'internal'); });
  });
});
