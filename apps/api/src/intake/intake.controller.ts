import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  createIntakeRequestSchema,
  intakeDraftRequestSchema,
  intakeRejectRequestSchema,
  intakeReturnRequestSchema,
  intakeSubmitRequestSchema,
  INTAKE_DEFAULT_DAYS,
  INTAKE_MAX_DAYS,
  type ApproveIntakeResponse,
  type CreateIntakeResponse,
  type IntakeDetail,
  type IntakeFileView,
  type IntakeListItem,
  type IntakePublicView,
} from '@s3c/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Identity } from '../tenancy/ctx.decorator';
import { PlatformAdmin } from '../tenancy/decorators';
import type { IdentityContext } from '../tenancy/request-context';
import { IntakeService, type PublicReq } from './intake.service';

const reissueSchema = z.object({ validDays: z.number().int().min(1).max(INTAKE_MAX_DAYS).default(INTAKE_DEFAULT_DAYS) });

/** Fichas do imóvel no console do superadmin: gerar link, acompanhar, devolver, recusar e aprovar. */
@Controller('platform/intakes')
@UseGuards(AuthGuard)
@PlatformAdmin()
export class PlatformIntakesController {
  constructor(private readonly intakes: IntakeService) {}

  @Post()
  create(@Identity() id: IdentityContext, @Body() body: unknown): Promise<CreateIntakeResponse> {
    const b = parseBody(createIntakeRequestSchema, body);
    return this.intakes.create(id, b);
  }

  @Get()
  list(): Promise<IntakeListItem[]> {
    return this.intakes.list();
  }

  @Get(':id')
  detail(@Param('id', new ParseUUIDPipe()) intakeId: string): Promise<IntakeDetail> {
    return this.intakes.detail(intakeId);
  }

  @Get(':id/files/:fileId')
  async file(@Param('id', new ParseUUIDPipe()) intakeId: string, @Param('fileId', new ParseUUIDPipe()) fileId: string, @Res() res: Response): Promise<void> {
    const f = await this.intakes.openFile(intakeId, fileId);
    res.setHeader('content-type', f.mime);
    res.setHeader('content-length', String(f.size));
    res.setHeader('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('cache-control', 'private, no-store');
    f.stream.on('error', () => res.destroy());
    f.stream.pipe(res);
  }

  @Post(':id/reissue')
  reissue(@Identity() id: IdentityContext, @Param('id', new ParseUUIDPipe()) intakeId: string, @Body() body: unknown): Promise<CreateIntakeResponse> {
    return this.intakes.reissue(id, intakeId, parseBody(reissueSchema, body ?? {}).validDays);
  }

  @Post(':id/revoke')
  @HttpCode(204)
  revoke(@Identity() id: IdentityContext, @Param('id', new ParseUUIDPipe()) intakeId: string): Promise<void> {
    return this.intakes.revoke(id, intakeId);
  }

  @Post(':id/return')
  @HttpCode(204)
  returnForCorrection(@Identity() id: IdentityContext, @Param('id', new ParseUUIDPipe()) intakeId: string, @Body() body: unknown): Promise<void> {
    return this.intakes.returnForCorrection(id, intakeId, parseBody(intakeReturnRequestSchema, body));
  }

  @Post(':id/reject')
  @HttpCode(204)
  reject(@Identity() id: IdentityContext, @Param('id', new ParseUUIDPipe()) intakeId: string, @Body() body: unknown): Promise<void> {
    return this.intakes.reject(id, intakeId, parseBody(intakeRejectRequestSchema, body).reason);
  }

  @Post(':id/approve')
  approve(@Identity() id: IdentityContext, @Param('id', new ParseUUIDPipe()) intakeId: string): Promise<ApproveIntakeResponse> {
    return this.intakes.approve(id, intakeId);
  }
}

/**
 * Ficha pública: o síndico preenche sem conta. O token vai no cabeçalho x-intake-token
 * (fora da URL da API e dos logs de acesso); ele é a credencial.
 */
@Controller('public/intakes')
export class PublicIntakesController {
  constructor(private readonly intakes: IntakeService) {}

  private req(req: Request): PublicReq {
    return { ip: req.ip ?? '', userAgent: String(req.headers['user-agent'] ?? '') };
  }

  @Get('current')
  view(@Headers('x-intake-token') token: string): Promise<IntakePublicView> {
    return this.intakes.view(String(token ?? ''));
  }

  @Post('draft')
  draft(@Headers('x-intake-token') token: string, @Body() body: unknown, @Req() req: Request) {
    return this.intakes.saveDraft(String(token ?? ''), parseBody(intakeDraftRequestSchema, body), this.req(req));
  }

  @Post('submit')
  submit(@Headers('x-intake-token') token: string, @Body() body: unknown, @Req() req: Request) {
    const b = parseBody(intakeSubmitRequestSchema, body);
    return this.intakes.submit(String(token ?? ''), b.data, this.req(req));
  }

  @Post('files')
  upload(
    @Headers('x-intake-token') token: string,
    @Headers('x-file-name') fileName: string,
    @Query('kind') kind: string,
    @Body() body: Buffer,
    @Req() req: Request,
  ): Promise<IntakeFileView> {
    let name = 'arquivo';
    try {
      name = decodeURIComponent(String(fileName ?? 'arquivo'));
    } catch {
      /* nome malformado: usa o padrão */
    }
    return this.intakes.upload(String(token ?? ''), String(kind ?? ''), name, body, this.req(req));
  }

  @Delete('files/:fileId')
  @HttpCode(204)
  remove(@Headers('x-intake-token') token: string, @Param('fileId', new ParseUUIDPipe()) fileId: string, @Req() req: Request): Promise<void> {
    return this.intakes.removeFile(String(token ?? ''), fileId, this.req(req));
  }
}
