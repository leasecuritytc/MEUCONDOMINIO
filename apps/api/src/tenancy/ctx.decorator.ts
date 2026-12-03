import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { IdentityContext, RequestContext } from './request-context';

export const Ctx = createParamDecorator((_: unknown, context: ExecutionContext): RequestContext => {
  const req = context.switchToHttp().getRequest<Request>();
  if (!req.ctx) throw new Error('Contexto ausente: rota sem AuthGuard ou marcada com @NoTenant');
  return req.ctx;
});

export const Identity = createParamDecorator((_: unknown, context: ExecutionContext): IdentityContext => {
  const req = context.switchToHttp().getRequest<Request>();
  if (!req.identity) throw new Error('Identidade ausente: use @NoTenant na rota');
  return req.identity;
});
