import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  maxBytesFor,
  MEDIA_LIMITS,
  mediaUrl,
  sniffMedia,
  type MediaItemView,
  type MediaListResponse,
  type MediaMetaInput,
  type MediaUpdateInput,
} from '@s3c/contracts';
import type pg from 'pg';
import type { Readable } from 'node:stream';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import type { RequestContext } from '../tenancy/request-context';
import { MediaStorage, TooLargeError } from './media.storage';

const notFound = () => new NotFoundException({ code: 'NOT_FOUND', message: 'Foto ou vídeo não encontrado(a)' });
const tooLarge = (msg: string) => new HttpException({ code: 'TOO_LARGE', message: msg }, HttpStatus.PAYLOAD_TOO_LARGE);
const MB = 1024 * 1024;

const COLS = 'id, kind, mime, title, alt_text, area, size_bytes, is_cover, position, created_at';

function view(r: Record<string, unknown>): MediaItemView {
  return {
    id: r.id as string,
    kind: r.kind as MediaItemView['kind'],
    mime: r.mime as MediaItemView['mime'],
    title: r.title as string,
    altText: r.alt_text as string,
    area: r.area as MediaItemView['area'],
    sizeBytes: Number(r.size_bytes),
    isCover: Boolean(r.is_cover),
    position: Number(r.position),
    createdAt: (r.created_at as Date).toISOString(),
    url: mediaUrl(r.id as string),
  };
}

export interface OpenedMedia {
  key: string;
  mime: string;
  size: number;
}

/** Fotos e vídeos do condomínio: todos do condomínio veem; só o superadmin envia, edita e arquiva. */
@Injectable()
export class MediaService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly storage: MediaStorage,
  ) {}

  private async usage(tx: pg.PoolClient) {
    const { rows } = await tx.query(
      `SELECT coalesce(sum(size_bytes), 0)::bigint AS bytes,
              count(*) FILTER (WHERE kind = 'photo')::int AS photos,
              count(*) FILTER (WHERE kind = 'video')::int AS videos
       FROM app.tenant_media WHERE archived_at IS NULL`,
    );
    const u = rows[0]!;
    return {
      bytes: Number(u.bytes),
      quotaBytes: MEDIA_LIMITS.tenantQuotaBytes,
      photos: u.photos as number,
      videos: u.videos as number,
      maxPhotos: MEDIA_LIMITS.maxPhotos,
      maxVideos: MEDIA_LIMITS.maxVideos,
    };
  }

  list(ctx: RequestContext): Promise<MediaListResponse> {
    return this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query(`SELECT ${COLS} FROM app.tenant_media WHERE archived_at IS NULL ORDER BY is_cover DESC, position, created_at`);
      return { items: rows.map(view), usage: await this.usage(tx) };
    });
  }

  async open(ctx: RequestContext, id: string): Promise<OpenedMedia> {
    const row = await this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query('SELECT storage_key, mime, size_bytes FROM app.tenant_media WHERE id = $1 AND archived_at IS NULL', [id]);
      return rows[0];
    });
    if (!row) throw notFound();
    return { key: row.storage_key as string, mime: row.mime as string, size: Number(row.size_bytes) };
  }

  /**
   * Envio em fluxo. Ordem: confere cota antes de receber; recebe com limite; descobre o tipo pelos bytes;
   * grava o registro e a auditoria na mesma transação, com a cota conferida de novo sob trava.
   */
  async upload(ctx: RequestContext, meta: MediaMetaInput, body: Readable): Promise<MediaItemView> {
    const before = await this.db.withTenant(ctx, (tx) => this.usage(tx));
    if (before.bytes >= before.quotaBytes) throw tooLarge('O espaço de fotos e vídeos deste condomínio acabou. Arquive itens antigos.');

    let received;
    try {
      received = await this.storage.receive(ctx.tenantId, body, MEDIA_LIMITS.videoMaxBytes);
    } catch (err) {
      if (err instanceof TooLargeError) throw tooLarge(`Arquivo acima do limite de ${MEDIA_LIMITS.videoMaxBytes / MB} MB.`);
      throw err;
    }
    const discardTmp = () => this.storage.discard(received.tmpKey);

    const type = sniffMedia(received.head);
    if (!type) {
      await discardTmp();
      throw new HttpException({ code: 'UNSUPPORTED_MEDIA', message: 'Envie foto JPG, PNG ou WebP, ou vídeo MP4 ou WebM.' }, HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    }
    if (received.size > maxBytesFor(type.kind)) {
      await discardTmp();
      throw tooLarge(`Foto acima do limite de ${MEDIA_LIMITS.photoMaxBytes / MB} MB.`);
    }
    if (type.kind === 'video' && meta.isCover) {
      await discardTmp();
      throw new BadRequestException({ code: 'VALIDATION', message: 'A capa precisa ser uma foto', fields: { isCover: 'A capa precisa ser uma foto' } });
    }

    const key = `media/${ctx.tenantId}/${received.id}.${type.ext}`;
    await this.storage.commit(received.tmpKey, key);
    try {
      return await this.db.withTenant(ctx, async (tx) => {
        // Trava o condomínio: dois envios ao mesmo tempo não furam a cota.
        await tx.query('SELECT id FROM app.tenants WHERE id = $1 FOR UPDATE', [ctx.tenantId]);
        const u = await this.usage(tx);
        if (u.bytes + received.size > u.quotaBytes) throw tooLarge('Este arquivo passa do espaço de fotos e vídeos do condomínio.');
        if (type.kind === 'photo' && u.photos >= u.maxPhotos)
          throw new ConflictException({ code: 'LIMIT', message: `Limite de ${u.maxPhotos} fotos atingido. Arquive alguma antes.` });
        if (type.kind === 'video' && u.videos >= u.maxVideos)
          throw new ConflictException({ code: 'LIMIT', message: `Limite de ${u.maxVideos} vídeos atingido. Arquive algum antes.` });
        if (meta.isCover) await tx.query('UPDATE app.tenant_media SET is_cover = false, updated_at = now() WHERE is_cover AND archived_at IS NULL');
        const pos = await tx.query(`SELECT coalesce(max(position) + 1, 0) AS p FROM app.tenant_media WHERE kind = $1 AND archived_at IS NULL`, [type.kind]);
        const { rows } = await tx.query(
          `INSERT INTO app.tenant_media (id, tenant_id, kind, mime, title, alt_text, area, storage_key, size_bytes, sha256, is_cover, position, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING ${COLS}`,
          [
            received.id,
            ctx.tenantId,
            type.kind,
            type.mime,
            meta.title,
            meta.altText,
            meta.area,
            key,
            received.size,
            received.sha256,
            meta.isCover,
            Math.min(999, Number(pos.rows[0]!.p)),
            ctx.userId,
          ],
        );
        const item = view(rows[0]!);
        await this.audit.record(tx, ctx, {
          action: 'media.upload',
          resource: { type: 'tenant_media', id: item.id },
          outcome: 'success',
          diff: {
            after: {
              kind: item.kind,
              mime: item.mime,
              title: item.title,
              area: item.area,
              sizeBytes: item.sizeBytes,
              sha256: received.sha256,
              isCover: item.isCover,
            },
          },
        });
        return item;
      });
    } catch (err) {
      await this.storage.discard(key);
      throw err;
    }
  }

  async update(ctx: RequestContext, id: string, b: MediaUpdateInput): Promise<MediaItemView> {
    return this.db.withTenant(ctx, async (tx) => {
      const cur = await tx.query(`SELECT ${COLS} FROM app.tenant_media WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [id]);
      const before = cur.rows[0];
      if (!before) throw notFound();
      if (b.isCover && before.kind !== 'photo') throw new BadRequestException({ code: 'VALIDATION', message: 'A capa precisa ser uma foto' });
      if (b.isCover)
        await tx.query('UPDATE app.tenant_media SET is_cover = false, updated_at = now() WHERE is_cover AND archived_at IS NULL AND id <> $1', [id]);
      const { rows } = await tx.query(
        `UPDATE app.tenant_media SET title = coalesce($2, title), alt_text = coalesce($3, alt_text), area = coalesce($4, area),
                is_cover = coalesce($5, is_cover), position = coalesce($6, position), updated_at = now()
         WHERE id = $1 RETURNING ${COLS}`,
        [id, b.title ?? null, b.altText ?? null, b.area ?? null, b.isCover ?? null, b.position ?? null],
      );
      const after = view(rows[0]!);
      const prev = view(before);
      await this.audit.record(tx, ctx, {
        action: 'media.update',
        resource: { type: 'tenant_media', id },
        outcome: 'success',
        diff: {
          before: { title: prev.title, altText: prev.altText, area: prev.area, isCover: prev.isCover, position: prev.position },
          after: { title: after.title, altText: after.altText, area: after.area, isCover: after.isCover, position: after.position },
        },
      });
      return after;
    });
  }

  /** Arquiva com data e motivo. O arquivo continua na pasta (nada é apagado de verdade). */
  async archive(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query(
        `UPDATE app.tenant_media SET archived_at = now(), archive_reason = $2, is_cover = false, updated_at = now()
         WHERE id = $1 AND archived_at IS NULL RETURNING title`,
        [id, reason],
      );
      if (!rows[0]) throw notFound();
      await this.audit.record(tx, ctx, {
        action: 'media.archive',
        resource: { type: 'tenant_media', id },
        outcome: 'success',
        diff: { after: { title: rows[0].title, reason } },
      });
    });
  }
}
