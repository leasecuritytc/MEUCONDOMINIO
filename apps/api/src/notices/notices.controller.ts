import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { archiveNoticeSchema, audienceListSchema, noticeInputSchema, noticeUpdateSchema, publishNoticeSchema, scheduleNoticeSchema } from '@s3c/contracts';
import { z } from 'zod';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx } from '../tenancy/ctx.decorator';
import { RequirePermission } from '../tenancy/decorators';
import type { RequestContext } from '../tenancy/request-context';
import { NoticesService } from './notices.service';

const uuid = new ParseUUIDPipe();
const previewSchema = z.object({ audience: audienceListSchema });

/** Quadro de avisos (M03). Leitura e ciência: notice.read; gestão: notice.publish. Rotas fixas antes de ":id". */
@Controller('notices')
@UseGuards(AuthGuard)
export class NoticesController {
  constructor(private readonly svc: NoticesService) {}

  @Get()
  @RequirePermission('notice.read')
  mural(@Ctx() ctx: RequestContext) {
    return this.svc.mural(ctx);
  }

  @Get('manage')
  @RequirePermission('notice.publish')
  manageList(@Ctx() ctx: RequestContext) {
    return this.svc.manageList(ctx);
  }

  @Get('manage/:id')
  @RequirePermission('notice.publish')
  manageDetail(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.manageDetail(ctx, id);
  }

  @Post('preview-audience')
  @HttpCode(200)
  @RequirePermission('notice.publish')
  preview(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.preview(ctx, parseBody(previewSchema, body).audience);
  }

  @Post()
  @RequirePermission('notice.publish')
  create(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.create(ctx, parseBody(noticeInputSchema, body));
  }

  @Get(':id')
  @RequirePermission('notice.read')
  detail(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.detail(ctx, id);
  }

  @Post(':id/ack')
  @HttpCode(200)
  @RequirePermission('notice.read')
  ack(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.acknowledge(ctx, id);
  }

  @Patch(':id')
  @HttpCode(204)
  @RequirePermission('notice.publish')
  update(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.update(ctx, id, parseBody(noticeUpdateSchema, body));
  }

  @Post(':id/publish')
  @HttpCode(200)
  @RequirePermission('notice.publish')
  publish(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.publish(ctx, id, parseBody(publishNoticeSchema, body ?? {}).confirmUrgent);
  }

  @Post(':id/schedule')
  @HttpCode(204)
  @RequirePermission('notice.publish')
  async schedule(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    await this.svc.schedule(ctx, id, new Date(parseBody(scheduleNoticeSchema, body).scheduledAt));
  }

  @Post(':id/unschedule')
  @HttpCode(204)
  @RequirePermission('notice.publish')
  async unschedule(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    await this.svc.unschedule(ctx, id);
  }

  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermission('notice.publish')
  async archive(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    await this.svc.archive(ctx, id, parseBody(archiveNoticeSchema, body).reason);
  }

  @Get(':id/report')
  @RequirePermission('notice.publish')
  report(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.report(ctx, id);
  }
}
