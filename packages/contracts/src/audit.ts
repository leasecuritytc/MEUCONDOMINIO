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

export interface TextLink {
  seq: number;
  payloadText: string;
  prevHash: string;
  hash: string;
}

/**
 * Verifica uma cadeia lida do banco usando o texto exato que entrou no hash (o `payload` jsonb reordena chaves).
 * Devolve o seq do primeiro elo com problema (hash errado, elo anterior errado ou buraco na sequência) ou null.
 */
export function verifyChainText(links: readonly TextLink[], startPrevHash = GENESIS_HASH): { brokenAt: number | null; reason: 'hash' | 'prev' | 'gap' | null } {
  let prev = startPrevHash;
  let expectedSeq = links[0]?.seq ?? 1;
  for (const l of links) {
    if (l.seq !== expectedSeq) return { brokenAt: l.seq, reason: 'gap' };
    if (l.prevHash !== prev) return { brokenAt: l.seq, reason: 'prev' };
    if (createHash('sha256').update(l.prevHash).update(l.payloadText).digest('hex') !== l.hash) return { brokenAt: l.seq, reason: 'hash' };
    prev = l.hash;
    expectedSeq++;
  }
  return { brokenAt: null, reason: null };
}
