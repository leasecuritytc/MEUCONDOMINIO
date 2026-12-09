import { Injectable } from '@nestjs/common';
import type pg from 'pg';
import { canonicalJSON } from '@s3c/contracts/audit';
import type { Role } from '@s3c/contracts';

export interface AuditEvent {
  action: string; // ex.: "membership.revoke"
  resource: { type: string; id: string | null };
  outcome: 'success' | 'denied' | 'error';
  diff?: { before?: Record<string, unknown>; after?: Record<string, unknown> };
}

/** Quem fez a ação. tenantId nulo grava na cadeia "global" (ações de plataforma e de conta). */
export interface AuditActor {
  tenantId: string | null;
  userId: string | null;
  roles: readonly Role[];
  ip: string;
  userAgent: string;
  sessionId: string | null;
  /** Visão de apoio: quem (superadmin) está de fato agindo; `userId` é o usuário visto. */
  supportBy?: string;
}

/** Campos que nunca entram no log, nem mascarados. */
const FORBIDDEN_KEYS = new Set(['password', 'apiKey', 'token', 'faceTemplate', 'cpf']);

function scrub(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return obj;
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, FORBIDDEN_KEYS.has(k) ? '[removido]' : v]));
}

/**
 * Grava auditoria na MESMA transação da ação: se a auditoria falhar,
 * a ação é desfeita (fail-closed). A API só grava; leitura é exclusiva do superadmin.
 */
@Injectable()
export class AuditService {
  async record(tx: pg.PoolClient | pg.Pool, actor: AuditActor, event: AuditEvent): Promise<string> {
    const payload = {
      occurredAt: new Date().toISOString(),
      tenantId: actor.tenantId,
      actor: actor.supportBy ? { userId: actor.supportBy, roles: ['platform_admin'], viewingAs: actor.userId } : { userId: actor.userId, roles: actor.roles },
      action: event.action,
      resource: event.resource,
      outcome: event.outcome,
      context: { ip: actor.ip, userAgent: actor.userAgent, sessionId: actor.sessionId },
      diff: event.diff ? { before: scrub(event.diff.before), after: scrub(event.diff.after) } : null,
    };
    const { rows } = await tx.query<{ hash: string }>('SELECT audit.append($1, $2, $3) AS hash', [
      actor.tenantId ? `tenant:${actor.tenantId}` : 'global',
      actor.tenantId,
      canonicalJSON(payload),
    ]);
    return rows[0]!.hash;
  }
}
