/**
 * Validadores de documentos brasileiros e formatos usados em todo o produto.
 * Funções puras, sem dependências, compartilhadas entre front e back.
 */

const onlyDigits = (v: string): string => v.replace(/\D/g, '');

function allSameDigits(d: string): boolean {
  return /^(\d)\1+$/.test(d);
}

/** Valida CPF pelos dois dígitos verificadores. Aceita com ou sem máscara. */
export function isValidCPF(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 11 || allSameDigits(d)) return false;
  const calc = (len: number): number => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}

/** Valida CNPJ numérico pelos dois dígitos verificadores. Aceita com ou sem máscara. */
export function isValidCNPJ(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 14 || allSameDigits(d)) return false;
  const calc = (len: number): number => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (weights[i] as number);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

/** Placa antiga (AAA9999) ou Mercosul (AAA9A99), normalizada sem hífen e em maiúsculas. */
export function normalizePlate(value: string): string {
  return value.replace(/[^a-z0-9]/gi, '').toUpperCase();
}

export function isValidPlate(value: string): boolean {
  return /^[A-Z]{3}\d[A-Z\d]\d{2}$/.test(normalizePlate(value));
}

export { onlyDigits };
