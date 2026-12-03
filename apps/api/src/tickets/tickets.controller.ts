import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  TICKET_STATUSES,
  TICKET_TYPES,
  assignSchema,
  decisionSchema,
  defenseSchema,
  messageInputSchema,
  ratingSchema,
  sanctionInputSchema,
  statusChangeSchema,
  ticketInputSchema,
  triageSchema,
} from '@s3c/contracts';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx } from '../tenancy/ctx.decorator';
import { RequirePermission } from '../tenancy/decorators';
import type { RequestContext } from '../tenancy/request-context';
import { TicketsService } from './tickets.service';

const uuid = new ParseUUIDPipe();
const oneOf = <T extends string>(list: readonly T[], v?: string) => (list.includes(v as T) ? (v as T) : undefined);

/**
 * Chamados (M04). Abrir, ver os próprios, conversar, avaliar, reabrir e defender-se: ticket.create (todos os papéis).
 * Tratar: ticket.manage. O serviço escolhe a projeção pelo papel; rotas fixas vêm antes de ":id".
 */
@Controller()
@UseGuards(AuthGuard)
export class TicketsController {
  constructor(private readonly svc: TicketsService) {}

  @Post('tickets')
  @RequirePermission('ticket.create')
  create(@Ctx() ctx: RequestContext, @Body() body: unknown) {
    return this.svc.create(ctx, parseBody(ticketInputSchema, body));
  }

  @Get('tickets')
  @RequirePermission('ticket.create')
  mine(@Ctx() ctx: RequestContext) {
    return this.svc.mine(ctx);
  }

  @Get('tickets/units')
  @RequirePermission('ticket.create')
  units(@Ctx() ctx: RequestContext, @Query('q') q?: string) {
    return this.svc.searchUnits(ctx, q ?? '');
  }

  @Get('tickets/respondent')
  @RequirePermission('ticket.create')
  respondent(@Ctx() ctx: RequestContext) {
    return this.svc.respondentList(ctx);
  }

  @Get('tickets/manage')
  @RequirePermission('ticket.manage')
  manage(@Ctx() ctx: RequestContext, @Query('status') status?: string, @Query('type') type?: string, @Query('sla') sla?: string) {
    return this.svc.manageList(ctx, { status: oneOf(TICKET_STATUSES, status), type: oneOf(TICKET_TYPES, type), sla: oneOf(['on_time', 'due_soon', 'overdue'] as const, sla) });
  }

  @Get('tickets/kpis')
  @RequirePermission('ticket.manage')
  kpis(@Ctx() ctx: RequestContext) {
    return this.svc.kpis(ctx);
  }

  @Get('tickets/:id')
  @RequirePermission('ticket.create')
  detail(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    return this.svc.detail(ctx, id);
  }

  @Post('tickets/:id/messages')
  @HttpCode(204)
  @RequirePermission('ticket.create')
  async message(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    const m = parseBody(messageInputSchema, body);
    await this.svc.postMessage(ctx, id, m.body, m.audience);
  }

  @Post('tickets/:id/triage')
  @HttpCode(204)
  @RequirePermission('ticket.manage')
  async triage(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    await this.svc.triage(ctx, id, parseBody(triageSchema, body));
  }

  @Post('tickets/:id/assign')
  @HttpCode(204)
  @RequirePermission('ticket.manage')
  async assign(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    await this.svc.assign(ctx, id, parseBody(assignSchema, body).userId);
  }

  @Post('tickets/:id/status')
  @HttpCode(204)
  @RequirePermission('ticket.manage')
  async status(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    const s = parseBody(statusChangeSchema, body);
    await this.svc.changeStatus(ctx, id, s.status, s.note);
  }

  @Post('tickets/:id/rate')
  @HttpCode(204)
  @RequirePermission('ticket.create')
  async rate(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    const r = parseBody(ratingSchema, body);
    await this.svc.rate(ctx, id, r.rating, r.comment);
  }

  @Post('tickets/:id/reopen')
  @HttpCode(204)
  @RequirePermission('ticket.create')
  async reopen(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string) {
    await this.svc.reopen(ctx, id);
  }

  @Post('tickets/:id/sanctions')
  @RequirePermission('ticket.manage')
  sanction(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    return this.svc.issueSanction(ctx, id, parseBody(sanctionInputSchema, body));
  }

  @Post('sanctions/:id/defense')
  @HttpCode(204)
  @RequirePermission('ticket.create')
  async defense(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    await this.svc.defend(ctx, id, parseBody(defenseSchema, body).text);
  }

  @Post('sanctions/:id/decide')
  @HttpCode(204)
  @RequirePermission('ticket.manage')
  async decide(@Ctx() ctx: RequestContext, @Param('id', uuid) id: string, @Body() body: unknown) {
    const d = parseBody(decisionSchema, body);
    await this.svc.decide(ctx, id, d.decision, d.note);
  }
}
