/**
 * Fotos e vídeos do condomínio (migração 0020): isolamento por condomínio, uma capa ativa,
 * coerência de tipo e tamanho, arquivamento com motivo e ausência de DELETE.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { randomUUID } from 'node:crypto';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

describe.skipIf(!APP_URL || !ADMIN_URL)('mídia do condomínio', () => {
  let admin: pg.Client;
  let app: pg.Client;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', uA: '', mediaB: '' };
  const sha = 'a'.repeat(64);
  const key = (tenant: string, ext = 'jpg') => `media/${tenant}/${randomUUID()}.${ext}`;

  async function asTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await app.query('BEGIN');
    try {
      await app.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)", [tenantId, ids.uA]);
      return await fn();
    } finally {
      await app.query('ROLLBACK');
    }
  }
  const insert = (tenant: string, over: Partial<Record<'kind' | 'mime' | 'size' | 'cover' | 'key', string | number | boolean>> = {}) =>
    app.query(
      `INSERT INTO app.tenant_media (tenant_id, kind, mime, title, alt_text, area, storage_key, size_bytes, sha256, is_cover)
       VALUES ($1, $2, $3, 'Fachada', 'Fachada do condomínio ao entardecer', 'facade', $4, $5, $6, $7) RETURNING id`,
      [tenant, over.kind ?? 'photo', over.mime ?? 'image/jpeg', over.key ?? key(tenant), over.size ?? 1000, sha, over.cover ?? false],
    );

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    app = new pg.Client({ connectionString: APP_URL });
    await admin.connect();
    await app.connect();
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Mídia A', lpad($1, 14, '7'), 'active', 10),
       ('condominium','vertical','Mídia B', lpad($1, 14, '8'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.uA = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'U') RETURNING id`, [`midia-${s}`])).rows[0].id;
    ids.mediaB = (
      await admin.query(
        `INSERT INTO app.tenant_media (tenant_id, kind, mime, title, alt_text, area, storage_key, size_bytes, sha256, is_cover)
         VALUES ($1, 'photo', 'image/webp', 'Piscina', 'Piscina adulta com deck de madeira', 'pool', $2, 2000, $3, true) RETURNING id`,
        [ids.tB, key(ids.tB, 'webp'), sha],
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await app?.end();
    await admin?.end();
  });

  it('A não vê, não altera e não grava mídia de B', async () => {
    await asTenant(ids.tA, async () => {
      expect((await app.query('SELECT 1 FROM app.tenant_media WHERE id = $1', [ids.mediaB])).rowCount).toBe(0);
      expect((await app.query(`UPDATE app.tenant_media SET title = 'Invadido' WHERE id = $1`, [ids.mediaB])).rowCount).toBe(0);
      await expect(insert(ids.tB)).rejects.toThrow(/row-level security/);
    });
    expect((await admin.query('SELECT title FROM app.tenant_media WHERE id = $1', [ids.mediaB])).rows[0].title).toBe('Piscina');
  });

  it('uma única capa ativa por condomínio; capa arquivada libera a vaga', async () => {
    await asTenant(ids.tA, async () => {
      await insert(ids.tA, { cover: true });
      await expect(insert(ids.tA, { cover: true })).rejects.toThrow(/duplicate key/);
    });
    await asTenant(ids.tB, async () => {
      // capa não pode ser arquivada sem deixar de ser capa
      await expect(app.query(`UPDATE app.tenant_media SET archived_at = now(), archive_reason = 'Foto antiga' WHERE id = $1`, [ids.mediaB])).rejects.toThrow(/check constraint/);
    });
    await asTenant(ids.tB, async () => {
      await app.query(`UPDATE app.tenant_media SET is_cover = false, archived_at = now(), archive_reason = 'Foto antiga' WHERE id = $1`, [ids.mediaB]);
      await insert(ids.tB, { cover: true });
    });
  });

  it('tipo, tamanho, caminho e arquivamento coerentes', async () => {
    await asTenant(ids.tA, () => expect(insert(ids.tA, { kind: 'video', mime: 'image/jpeg' })).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, () => expect(insert(ids.tA, { kind: 'video', mime: 'video/mp4', key: key(ids.tA, 'mp4'), cover: true })).rejects.toThrow(/check constraint/)); // vídeo não é capa
    await asTenant(ids.tA, () => expect(insert(ids.tA, { size: 11 * 1024 * 1024 })).rejects.toThrow(/check constraint/)); // foto acima de 10 MB
    await asTenant(ids.tA, () => expect(insert(ids.tA, { mime: 'image/svg+xml' })).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, () => expect(insert(ids.tA, { key: '../../etc/passwd' })).rejects.toThrow(/check constraint/));
    await asTenant(ids.tA, async () => {
      const id = (await insert(ids.tA)).rows[0].id;
      await expect(app.query(`UPDATE app.tenant_media SET archived_at = now() WHERE id = $1`, [id])).rejects.toThrow(/check constraint/); // sem motivo
    });
    await asTenant(ids.tA, async () => {
      await insert(ids.tA, { kind: 'video', mime: 'video/mp4', key: key(ids.tA, 'mp4'), size: 150 * 1024 * 1024 });
    });
  });

  it('a API não apaga mídia', async () => {
    await asTenant(ids.tB, async () => {
      await expect(app.query('DELETE FROM app.tenant_media WHERE id = $1', [ids.mediaB])).rejects.toThrow(/permission denied/);
    });
  });
});
