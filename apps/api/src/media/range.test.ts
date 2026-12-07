import { describe, expect, it } from 'vitest';
import { parseRange } from './range';

describe('parseRange', () => {
  it('sem cabeçalho devolve o arquivo inteiro', () => {
    expect(parseRange(undefined, 1000)).toBeNull();
  });
  it('intervalos abertos, fechados e sufixo', () => {
    expect(parseRange('bytes=0-', 1000)).toEqual({ start: 0, end: 999 });
    expect(parseRange('bytes=100-199', 1000)).toEqual({ start: 100, end: 199 });
    expect(parseRange('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange('bytes=-200', 1000)).toEqual({ start: 800, end: 999 });
  });
  it('recusa o que não dá para atender', () => {
    for (const h of ['bytes=1000-', 'bytes=5-2', 'bytes=-', 'bytes=0-1,5-9', 'items=0-1', 'bytes=-0']) expect(parseRange(h, 1000)).toBe('invalid');
  });
});
