import { describe, expect, it } from 'vitest';
import { GENESIS_HASH, canonicalJSON, computeAuditHash, verifyChain, type ChainLink } from './audit.js';

function buildChain(payloads: unknown[]): ChainLink[] {
  let prev = GENESIS_HASH;
  return payloads.map((payload, i) => {
    const hash = computeAuditHash(prev, payload);
    const link = { seq: i + 1, payload, prevHash: prev, hash };
    prev = hash;
    return link;
  });
}

describe('cadeia de auditoria', () => {
  it('JSON canônico independe da ordem das chaves', () => {
    expect(canonicalJSON({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJSON({ a: { c: 3, d: 2 }, b: 1 }));
  });

  it('cadeia íntegra verifica', () => {
    const chain = buildChain([{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(verifyChain(chain)).toBeNull();
  });

  it.each([1, 2, 3, 4, 5])('detecta adulteração no registro %i', (seq) => {
    const chain = buildChain([{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }, { a: 5 }]);
    const target = chain[seq - 1]!;
    target.payload = { a: 999 };
    expect(verifyChain(chain)).toBe(seq);
  });

  it('detecta remoção de registro', () => {
    const chain = buildChain([{ a: 1 }, { a: 2 }, { a: 3 }]);
    chain.splice(1, 1);
    expect(verifyChain(chain)).toBe(3);
  });
});
