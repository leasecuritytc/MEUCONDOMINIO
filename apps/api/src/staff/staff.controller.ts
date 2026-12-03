import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  STAFF_SCOPES,
  endCompanySchema,
  serviceCompanyInputSchema,
  staffDocumentInputSchema,
  staffInputSchema,
  staffReasonSchema,
  staffUpdateSchema,
  type StaffScope,
} from '@s3c/contracts';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx } from '../tenancy/ctx.decorator';
import { RequirePermission } from '../tenancy/decorators';
import type { RequestContext } from '../tenancy/request-context';
import { StaffService } from './staff.service';

const uuid = new ParseUUIDPipe();
const optionalUuid = (v: string | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);

/** Colaboradores e empresas terceirizadas (M02, E2.7/E2.8). Leitura: staff.read; escrita: staff.write. */
@Controller()
@UseGuards(AuthGuard)
export class StaffController {
  constructor(private readonly svc: StaffService) {}

  @Get('staff')
  @RequirePermission('staff.read')
  list(
    @Ctx() ctx: RequestContext,
    @Query('scope') scope?: string,
    @Query('companyId') companyId?: string,
    @Query('q') q?: string,
    @Query('encerrados') ended?: string,
  ) {
    const s = STAFF_SCOPES.includes(scope as StaffScope) ? (scope as StaffScope) : undefined;
    return this.svc.list(ctx, { scope: s, companyId: optionalUuid(companyId), search: q, includeEnded: ended === '1' });
  }

  @Post('staff')
  @RequirePermission('staff.write')
  create(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.create(ctx, parseBody(staffInputSchema, body));
  }

  @Get('staff/:id')
  @RequirePermission('staff.read')
  detail(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.detail(ctx, id);
  }

  @Patch('staff/:id')
  @RequirePermission('staff.write')
  update(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.update(ctx, id, parseBody(staffUpdateSchema, body));
  }

  @Post('staff/:id/suspend')
  @HttpCode(204)
  @RequirePermission('staff.write')
  suspend(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.setStatus(ctx, id, 'suspend', parseBody(staffReasonSchema, body).reason);
  }

  @Post('staff/:id/reactivate')
  @HttpCode(204)
  @RequirePermission('staff.write')
  reactivate(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.setStatus(ctx, id, 'reactivate');
  }

  @Post('staff/:id/end')
  @HttpCode(204)
  @RequirePermission('staff.write')
  end(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.setStatus(ctx, id, 'end', parseBody(staffReasonSchema, body).reason);
  }

  @Post('staff/:id/documents')
  @RequirePermission('staff.write')
  addDocument(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.addDocument(ctx, id, parseBody(staffDocumentInputSchema, body));
  }

  @Post('staff-documents/:id/end')
  @HttpCode(204)
  @RequirePermission('staff.write')
  endDocument(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endDocument(ctx, id, parseBody(staffReasonSchema, body).reason);
  }

  @Get('service-companies')
  @RequirePermission('staff.read')
  companies(@Ctx() ctx: RequestContext, @Query('encerradas') ended?: string) {
    return this.svc.companies(ctx, ended === '1');
  }

  @Post('service-companies')
  @RequirePermission('staff.write')
  createCompany(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.createCompany(ctx, parseBody(serviceCompanyInputSchema, body));
  }

  @Patch('service-companies/:id')
  @HttpCode(204)
  @RequirePermission('staff.write')
  updateCompany(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.updateCompany(ctx, id, parseBody(serviceCompanyInputSchema, body));
  }

  @Post('service-companies/:id/end')
  @RequirePermission('staff.write')
  endCompany(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.endCompany(ctx, id, parseBody(endCompanySchema, body));
  }
}
