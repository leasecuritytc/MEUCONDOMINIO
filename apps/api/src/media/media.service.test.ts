/**
 * Serviço de mídia contra o banco de verdade (pula sem DATABASE_URL): envio em fluxo, tipo real pelos bytes,
 * limite por tipo, capa única, arquivamento com auditoria e isolamento da pasta por condomínio.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import pg from 'pg';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import type { RequestContext } from '../tenancy/request-context';
import { MediaService } from './media.service';
import { MediaStorage } from './media.storage';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.alloc(300, 2)]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const stream = (b: Buffer, chunk = 64) =>
  Readable.from(
    (function* () {
      for (let i = 0; i < b.length; i += chunk) yield b.subarray(i, i + chunk);
    })(),
  );

describe.skipIf(!APP_URL || !ADMIN_URL)('MediaService', () => {
  const dir = mkdtempSync(join(tmpdir(), 'midia-'));
  let admin: pg.Client;
  let svc: MediaService;
  let db: DbService;
  let ctx: RequestContext;
  const s = Date.now().toString().slice(-7);

  beforeAll(async () => {
    process.env.MEDIA_DIR = dir;
    admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    const tenantId = (
      await admin.query(
        `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES ('condominium','vertical','Mídia Svc', lpad($1, 14, '9'), 'active', 10) RETURNING id`,
        [s],
      )
    ).rows[0].id;
    const userId = (
      await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Super') RETURNING id`, [`midia-svc-${s}`])
    ).rows[0].id;
    db = new DbService();
    svc = new MediaService(db, new AuditService(), new MediaStorage());
    ctx = {
      tenantId,
      userId,
      roles: ['platform_admin'],
      unitIds: [],
      isPlatformAdmin: true,
      acr: 'aal2',
      sessionId: null,
      ip: '127.0.0.1',
      userAgent: 'teste',
    };
  });

  afterAll(async () => {
    await db?.onModuleDestroy();
    await admin?.end();
    rmSync(dir, { recursive: true, force: true });
  });

  it('envia foto e vídeo, descobre o tipo pelos bytes e grava auditoria', async () => {
    const photo = await svc.upload(ctx, { title: 'Fachada', altText: 'Fachada com portaria e jardim', area: 'facade', isCover: true }, stream(PNG));
    expect(photo).toMatchObject({ kind: 'photo', mime: 'image/png', isCover: true, sizeBytes: PNG.length, url: `/api/midia/${photo.id}` });
    const video = await svc.upload(ctx, { title: 'Tour', altText: 'Passeio pelas áreas comuns', area: 'other', isCover: false }, stream(MP4));
    expect(video.mime).toBe('video/mp4');
    const files = readdirSync(join(dir, 'media', ctx.tenantId)).sort();
    expect(files).toEqual([`${photo.id}.png`, `${video.id}.mp4`].sort());
    const audit = await admin.query(`SELECT count(*)::int AS n FROM audit.audit_log WHERE tenant_id = $1 AND payload->>'action' = 'media.upload'`, [
      ctx.tenantId,
    ]);
    expect(audit.rows[0].n).toBe(2);
    const list = await svc.list(ctx);
    expect(list.items.map((i) => i.id)).toEqual([photo.id, video.id]);
    expect(list.usage).toMatchObject({ photos: 1, videos: 1, bytes: PNG.length + MP4.length });
  });

  it('recusa SVG/HTML e não deixa arquivo para trás', async () => {
    await expect(
      svc.upload(ctx, { title: 'Falsa', altText: 'Arquivo que finge ser imagem', area: 'other', isCover: false }, stream(SVG)),
    ).rejects.toMatchObject({ status: 415 });
    expect(readdirSync(join(dir, 'media', ctx.tenantId)).some((f) => f.endsWith('.part'))).toBe(false);
  });

  it('recusa vídeo como capa', async () => {
    await expect(svc.upload(ctx, { title: 'Capa', altText: 'Vídeo que não pode ser capa', area: 'other', isCover: true }, stream(MP4))).rejects.toMatchObject({
      status: 400,
    });
  });

  it('troca de capa mantém uma só e arquivar tira da lista', async () => {
    const b = await svc.upload(ctx, { title: 'Piscina', altText: 'Piscina com deck de madeira', area: 'pool', isCover: false }, stream(PNG));
    await svc.update(ctx, b.id, { isCover: true });
    const list = await svc.list(ctx);
    expect(list.items.filter((i) => i.isCover).map((i) => i.id)).toEqual([b.id]);
    await svc.archive(ctx, b.id, 'Foto desatualizada');
    expect((await svc.list(ctx)).items.some((i) => i.id === b.id)).toBe(false);
    await expect(svc.open(ctx, b.id)).rejects.toMatchObject({ status: 404 });
    // o arquivo continua guardado (nada é apagado de verdade)
    expect(readdirSync(join(dir, 'media', ctx.tenantId))).toContain(`${b.id}.png`);
  });

  it('outro condomínio não abre a mídia', async () => {
    const other = (
      await admin.query(
        `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES ('condominium','vertical','Outro', lpad($1, 14, '4'), 'active', 10) RETURNING id`,
        [s],
      )
    ).rows[0].id;
    const item = (await svc.list(ctx)).items[0]!;
    await expect(svc.open({ ...ctx, tenantId: other }, item.id)).rejects.toMatchObject({ status: 404 });
  });
});
