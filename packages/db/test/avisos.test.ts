/**
 * Avisos (migração 0007, M03): isolamento por condomínio nas três tabelas, FKs compostas,
 * regras de estado e imutabilidade do histórico de versões.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('avisos', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', uA: '', noticeA: '', noticeB: '', personA: '', personB: '' };

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.uA]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const audience = JSON.stringify([{ kind: 'all' }]);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Avisos A', lpad($1, 14, '5'), 'active', 10),
       ('condominium','vertical','Avisos B', lpad($1, 14, '6'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.uA = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`avisos-${s}`])).rows[0].id;
    const n = (tenant: string) =>
      admin.query(
        `INSERT INTO app.notices (tenant_id, title, body_markdown, category, audience, status, published_at, recipients_count)
         VALUES ($1, 'Aviso de teste', 'Corpo do aviso de teste', 'general', $2::jsonb, 'published', now(), 1) RETURNING id`,
        [tenant, audience],
      );
    ids.noticeA = (await n(ids.tA)).rows[0].id;
    ids.noticeB = (await n(ids.tB)).rows[0].id;
    ids.personA = (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1, 'Pessoa A') RETURNING id`, [ids.tA])).rows[0].id;
    ids.personB = (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1, 'Pessoa B') RETURNING id`, [ids.tB])).rows[0].id;
    await admin.query(`INSERT INTO app.notice_recipients (tenant_id, notice_id, person_id, has_login) VALUES ($1,$2,$3,true)`, [ids.tB, ids.noticeB, ids.personB]);
    await admin.query(`INSERT INTO app.notice_versions (tenant_id, notice_id, version, title, body_markdown) VALUES ($1,$2,1,'Antigo','Texto antigo do aviso')`, [ids.tB, ids.noticeB]);
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('A não vê nem altera avisos, destinatários e versões de B', async () => {
    await asTenant(ids.tA, async () => {
      expect((await app.query('SELECT 1 FROM app.notices WHERE id = $1', [ids.noticeB])).rowCount).toBe(0);
      expect((await app.query('SELECT 1 FROM app.notice_recipients WHERE notice_id = $1', [ids.noticeB])).rowCount).toBe(0);
      expect((await app.query('SELECT 1 FROM app.notice_versions WHERE notice_id = $1', [ids.noticeB])).rowCount).toBe(0);
      expect((await app.query(`UPDATE app.notices SET title = 'Invadido!!' WHERE id = $1`, [ids.noticeB])).rowCount).toBe(0);
      expect((await app.query(`UPDATE app.notice_recipients SET acknowledged_at = now(), opened_at = now() WHERE notice_id = $1`, [ids.noticeB])).rowCount).toBe(0);
    });
    expect((await admin.query('SELECT title FROM app.notices WHERE id = $1', [ids.noticeB])).rows[0].title).toBe('Aviso de teste');
  });

  it('A não grava aviso nem destinatário apontando para B (RLS e FK composta)', async () => {
    await asTenant(ids.tA, async () => {
      await expect(
        app.query(`INSERT INTO app.notices (tenant_id, title, body_markdown, category, audience) VALUES ($1,'Aviso falso','Texto do aviso falso','general',$2::jsonb)`, [ids.tB, audience]),
      ).rejects.toThrow(/row-level security/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(`INSERT INTO app.notice_recipients (tenant_id, notice_id, person_id, has_login) VALUES ($1,$2,$3,true)`, [ids.tA, ids.noticeB, ids.personA])).rejects.toThrow(/foreign key/);
    });
    await asTenant(ids.tA, async () => {
      await app.query(`INSERT INTO app.notices (tenant_id, title, body_markdown, category, audience) VALUES ($1,'Aviso certo','Texto do aviso certo','general',$2::jsonb)`, [ids.tA, audience]);
      await expect(
        app.query(`INSERT INTO app.notice_recipients (tenant_id, notice_id, person_id, has_login) VALUES ($1,$2,$3,true)`, [ids.tA, ids.noticeA, ids.personB]),
      ).rejects.toThrow(/foreign key/);
    });
  });

  it('a API não apaga: sem DELETE em nenhuma tabela', async () => {
    await asTenant(ids.tA, async () => {
      await expect(app.query('DELETE FROM app.notices WHERE id = $1', [ids.noticeA])).rejects.toThrow(/permission denied/);
    });
    await asTenant(ids.tB, async () => {
      await expect(app.query('DELETE FROM app.notice_recipients WHERE notice_id = $1', [ids.noticeB])).rejects.toThrow(/permission denied/);
    });
  });

  it('histórico de versões é imutável', async () => {
    await asTenant(ids.tB, async () => {
      await expect(app.query(`UPDATE app.notice_versions SET title = 'Reescrito' WHERE notice_id = $1`, [ids.noticeB])).rejects.toThrow(/permission denied/);
    });
  });

  it('regras de estado e de conteúdo', async () => {
    const ins = (cols: string, vals: string) => app.query(`INSERT INTO app.notices (tenant_id, title, body_markdown, category, audience, ${cols}) VALUES ($1,'Título válido','Corpo válido do aviso','general',$2::jsonb, ${vals})`, [ids.tA, audience]);
    await asTenant(ids.tA, () => expect(ins('status', `'scheduled'`)).rejects.toThrow(/check constraint/)); // agendado sem data
    await asTenant(ids.tA, () => expect(ins('status', `'published'`)).rejects.toThrow(/check constraint/)); // publicado sem data
    await asTenant(ids.tA, () => expect(ins('status', `'archived'`)).rejects.toThrow(/check constraint/)); // arquivado sem data e motivo
    await asTenant(ids.tA, () => expect(ins('priority', `'critica'`)).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, () => expect(ins('channels', `'{push}'`)).rejects.toThrow(/check constraint/)); // mural é obrigatório
    await asTenant(ids.tA, () => expect(ins('channels', `'{in_app,telegram}'`)).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, async () => {
      await expect(app.query(`INSERT INTO app.notices (tenant_id, title, body_markdown, category, audience) VALUES ($1,'Oi','Corpo válido do aviso','general',$2::jsonb)`, [ids.tA, audience])).rejects.toThrow(/check constraint/);
    });
    await asTenant(ids.tA, async () => {
      await expect(app.query(`INSERT INTO app.notices (tenant_id, title, body_markdown, category, audience) VALUES ($1,'Título válido','Corpo válido do aviso','general','[]'::jsonb)`, [ids.tA])).rejects.toThrow(/check constraint/);
    });
  });

  it('ciência exige abertura', async () => {
    await asTenant(ids.tB, async () => {
      await expect(app.query(`UPDATE app.notice_recipients SET acknowledged_at = now() WHERE notice_id = $1`, [ids.noticeB])).rejects.toThrow(/check constraint/);
    });
  });
});
