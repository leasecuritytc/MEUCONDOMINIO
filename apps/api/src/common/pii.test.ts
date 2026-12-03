import { beforeAll, describe, expect, it } from 'vitest';
import { decryptPII, encryptPII } from './pii';

beforeAll(() => {
  process.env.PII_ENC_KEY = 'chave-de-teste-0123456789abcdef0123456789';
});

describe('cifra de dados pessoais', () => {
  it('cifra e decifra; cada cifragem é diferente; adulteração é detectada', () => {
    const a = encryptPII('52998224725');
    const b = encryptPII('52998224725');
    expect(a).not.toBe(b);
    expect(a).not.toContain('52998224725');
    expect(decryptPII(a)).toBe('52998224725');
    const parts = a.split('.');
    parts[3] = Buffer.from('00000000000').toString('base64url');
    expect(() => decryptPII(parts.join('.'))).toThrow();
  });
});
