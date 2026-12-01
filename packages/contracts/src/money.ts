/**
 * Dinheiro sempre em centavos inteiros. Nenhum float em cálculos financeiros.
 */
export type Cents = number & { readonly __brand: 'Cents' };

export function cents(value: number): Cents {
  if (!Number.isSafeInteger(value)) throw new RangeError(`Valor em centavos deve ser inteiro: ${value}`);
  return value as Cents;
}

/**
 * Rateia um total entre participantes proporcionalmente aos pesos, garantindo que
 * a soma das parcelas seja exatamente o total (método do maior resto).
 * Pesos podem ser frações ideais em string decimal ("0.01234567", até 8 casas) ou números inteiros.
 */
export function allocate(total: Cents, weights: readonly (string | number)[]): Cents[] {
  if (weights.length === 0) return [];
  // Converte pesos para inteiros escalados (8 casas) para evitar float.
  const SCALE = 100_000_000n;
  const scaled = weights.map((w) => {
    const s = typeof w === 'number' ? String(w) : w;
    if (!/^\d+(\.\d{1,8})?$/.test(s)) throw new RangeError(`Peso inválido: ${s}`);
    const [int = '0', frac = ''] = s.split('.');
    return BigInt(int) * SCALE + BigInt(frac.padEnd(8, '0'));
  });
  const sum = scaled.reduce((a, b) => a + b, 0n);
  if (sum === 0n) throw new RangeError('Soma dos pesos não pode ser zero');
  const t = BigInt(total);
  const base = scaled.map((w) => (t * w) / sum);
  const remainders = scaled.map((w, i) => ({ i, r: (t * w) % sum }));
  let leftover = t - base.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i));
  for (const { i } of remainders) {
    if (leftover === 0n) break;
    base[i] = (base[i] as bigint) + 1n;
    leftover -= 1n;
  }
  return base.map((v) => cents(Number(v)));
}

export function formatBRL(value: Cents): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value / 100);
}
