import { Injectable } from '@nestjs/common';
import type pg from 'pg';
import { canonicalJSON } from '@s3c/contracts/audit';
import type { RequestContext } from '../tenancy/request-context';

export interface AuditEvent {
  action: string; // ex.: "membership.revoke"
  resource: { type: string; id: string | null };
  outcome: 'success' | 'denied' | 'error';
  diff?: { before?: Record<string, unknown>; after?: Record<string, unknown> };
}

/** Campos que nunca entram no log, nem mascarados. */
const FORBIDDEN_KEYS = new Set(['password', 'apiKey', 'token', 'faceTemplate', 'cpf']);

function scrub(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return obj;
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, FORBIDDEN_KEYS.has(k) ? '[removido]' : v]));
}

/**
 * Grava auditoria na MESMA transação da ação (tx de withTenant): se a auditoria falhar,
 * a ação é desfeita (fail-closed). A API só grava; leitura é exclusiva do superadmin.
 */
@Injectable()
export class AuditService {
  async record(tx: pg.PoolClient, ctx: RequestContext, event: AuditEvent): Promise<string> {
    const payload = {
      occurredAt: new Date().toISOString(),
      tenantId: ctx.tenantId,
      actor: { userId: ctx.userId, roles: ctx.roles },
      action: event.action,
      resource: event.resource,
      outcome: event.outcome,
      context: { ip: ctx.ip, userAgent: ctx.userAgent, sessionId: ctx.sessionId },
      diff: event.diff ? { before: scrub(event.diff.before), after: scrub(event.diff.after) } : null,
    };
    const { rows } = await tx.query<{ hash: string }>('SELECT audit.append($1, $2, $3) AS hash', [
      `tenant:${ctx.tenantId}`,
      ctx.tenantId,
      canonicalJSON(payload),
    ]);
    return rows[0]!.hash;
  }
}
