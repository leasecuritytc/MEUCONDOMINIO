import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import {
  acceptExistingInvitationSchema,
  acceptInvitationRequestSchema,
  createInvitationRequestSchema,
  type CreateInvitationResponse,
  type InvitationListItem,
  type InvitationPreview,
} from '@s3c/contracts';
import type { Request } from 'express';
import { parseBody } from '../common/validation';
import { AuthGuard } from '../tenancy/auth.guard';
import { Ctx, Identity } from '../tenancy/ctx.decorator';
import { NoTenant, RequirePermission } from '../tenancy/decorators';
import type { IdentityContext, RequestContext } from '../tenancy/request-context';
import { InvitationsService } from './invitations.service';

/** Gestão de convites pelo condomínio (síndico, administradora, subsíndico, gerente). */
@Controller('invitations')
@UseGuards(AuthGuard)
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post()
  @RequirePermission('invitation.create')
  create(@Ctx() ctx: RequestContext, @Body() body: unknown): Promise<CreateInvitationResponse> {
    return this.invitations.create(ctx, parseBody(createInvitationRequestSchema, body));
  }

  @Get()
  @RequirePermission('people.read')
  list(@Ctx() ctx: RequestContext): Promise<InvitationListItem[]> {
    return this.invitations.list(ctx);
  }

  @Post(':id/revoke')
  @HttpCode(204)
  @RequirePermission('invitation.create')
  revoke(@Ctx() ctx: RequestContext, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    return this.invitations.revoke(ctx, id);
  }

  /** Quem já tem conta aceita o convite logado. */
  @Post('accept-existing')
  @NoTenant()
  acceptExisting(@Identity() id: IdentityContext, @Body() body: unknown) {
    const b = parseBody(acceptExistingInvitationSchema, body);
    return this.invitations.acceptExisting(id, b.token, b);
  }
}

/** Rotas públicas do convite (a pessoa ainda não tem conta). O token é a credencial. */
@Controller('public/invitations')
export class PublicInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get('preview')
  preview(@Query('token') token: string): Promise<InvitationPreview> {
    return this.invitations.preview(String(token ?? ''));
  }

  @Post('accept')
  accept(@Body() body: unknown, @Req() req: Request) {
    const b = parseBody(acceptInvitationRequestSchema, body);
    return this.invitations.acceptNew(
      { token: b.token, displayName: b.displayName, cpf: b.cpf || undefined, password: b.password, termsVersion: b.termsVersion, privacyVersion: b.privacyVersion },
      { ip: req.ip ?? '', userAgent: req.headers['user-agent'] ?? '' },
    );
  }
}
