import { createHash } from 'node:crypto';

/**
 * Cadeia de hash da auditoria (PRD M14). Cada registro aponta para o hash do anterior;
 * qualquer alteração em um registro quebra a verificação a partir dele.
 * Usa SHA-256 sobre JSON canônico (chaves ordenadas), para hash determinístico.
 */

export const GENESIS_HASH = '0'.repeat(64);

export function canonicalJSON(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJSON(obj[k])}`).join(',')}}`;
}

export function computeAuditHash(prevHash: string, payload: unknown): string {
  return createHash('sha256').update(prevHash).update(canonicalJSON(payload)).digest('hex');
}

export interface ChainLink {
  seq: number;
  payload: unknown;
  prevHash: string;
  hash: string;
}

/** Retorna o seq do primeiro elo adulterado, ou null se a cadeia estiver íntegra. */
export function verifyChain(links: readonly ChainLink[], startPrevHash = GENESIS_HASH): number | null {
  let prev = startPrevHash;
  for (const link of links) {
    if (link.prevHash !== prev) return link.seq;
    if (computeAuditHash(link.prevHash, link.payload) !== link.hash) return link.seq;
    prev = link.hash;
  }
  return null;
}
