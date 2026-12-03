/** "1.234,56" → 123456 centavos, sem float. NaN se o texto não for um valor em reais. */
export function parseReais(text: string): number {
  const m = /^(\d+)(?:,(\d{1,2}))?$/.exec(text.trim().replace(/\./g, '').replace(/^R\$\s*/, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0) : NaN;
}
