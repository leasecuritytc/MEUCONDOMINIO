import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import { MEDIA_LIMITS, mediaArchiveSchema, mediaMetaSchema, mediaUpdateSchema, type MediaItemView, type MediaListResponse } from '@s3c/contracts';
import type { Request, Response } from 'express';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx } from '../tenancy/ctx.decorator';
import { RequirePermission } from '../tenancy/decorators';
import type { RequestContext } from '../tenancy/request-context';
import { MediaService } from './media.service';
import { MediaStorage } from './media.storage';
import { parseRange } from './range';

const uuid = new ParseUUIDPipe();

/** Fotos e vídeos do condomínio. Leitura para todo o condomínio; envio, edição e arquivo só do superadmin. */
@Controller('media')
@UseGuards(AuthGuard)
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly storage: MediaStorage,
  ) {}

  @Get()
  @RequirePermission('tenant.read')
  list(@Ctx() ctx: RequestContext): Promise<MediaListResponse> {
    return this.media.list(ctx);
  }

  /** Arquivo com suporte a Range (o vídeo avança e volta sem baixar tudo). */
  @Get(':id/file')
  @RequirePermission('tenant.read')
  async file(
    @Ctx() ctx: RequestContext,
    @Param('id', uuid) id: string,
    @Headers('range') rangeHeader: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const f = await this.media.open(ctx, id);
    const range = parseRange(rangeHeader, f.size);
    res.setHeader('content-type', f.mime);
    res.setHeader('accept-ranges', 'bytes');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy', "default-src 'none'; sandbox");
    res.setHeader('cache-control', 'private, max-age=3600');
    if (range === 'invalid') {
      res.status(416).setHeader('content-range', `bytes */${f.size}`);
      res.end();
      return;
    }
    if (range) {
      res.status(206);
      res.setHeader('content-range', `bytes ${range.start}-${range.end}/${f.size}`);
      res.setHeader('content-length', String(range.end - range.start + 1));
    } else {
      res.setHeader('content-length', String(f.size));
    }
    const stream = this.storage.read(f.key, range ?? undefined);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }

  /**
   * Envio em fluxo: o corpo são os bytes do arquivo; título, texto alternativo e área vão no cabeçalho
   * x-media-meta (JSON codificado). O tipo real é conferido pelos primeiros bytes.
   */
  @Post()
  @RequirePermission('media.manage')
  async upload(
    @Ctx() ctx: RequestContext,
    @Headers('x-media-meta') metaHeader: string | undefined,
    @Headers('content-length') length: string | undefined,
    @Req() req: Request,
  ): Promise<MediaItemView> {
    let raw: unknown;
    try {
      raw = JSON.parse(decodeURIComponent(String(metaHeader ?? '')));
    } catch {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Informe título, descrição e área' });
    }
    const meta = parseBody(mediaMetaSchema, raw);
    if (length && Number(length) > MEDIA_LIMITS.videoMaxBytes) {
      throw new BadRequestException({ code: 'TOO_LARGE', message: `Arquivo acima do limite de ${MEDIA_LIMITS.videoMaxBytes / 1024 / 1024} MB.` });
    }
    return this.media.upload(ctx, meta, req);
  }

  @Patch(':id')
  @RequirePermission('media.manage')
  update(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown): Promise<MediaItemView> {
    return this.media.update(ctx, id, parseBody(mediaUpdateSchema, body));
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermission('media.manage')
  archive(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown): Promise<void> {
    return this.media.archive(ctx, id, parseBody(mediaArchiveSchema, body).reason);
  }
}
