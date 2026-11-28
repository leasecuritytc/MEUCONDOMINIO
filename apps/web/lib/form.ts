import type { z } from 'zod';

export type FieldErrors = Record<string, string>;

/** Valida dados de formulário com o schema compartilhado e devolve erros por campo. */
export function validate<S extends z.ZodType>(schema: S, data: unknown): { ok: true; data: z.infer<S> } | { ok: false; errors: FieldErrors } {
  const r = schema.safeParse(data);
  if (r.success) return { ok: true, data: r.data };
  const errors: FieldErrors = {};
  for (const i of r.error.issues) errors[i.path.join('.') || '_'] ??= i.message;
  return { ok: false, errors };
}

export const intOrUndef = (v: FormDataEntryValue | null) => (v === null || String(v).trim() === '' ? undefined : Number(v));
export const strOrUndef = (v: FormDataEntryValue | null) => (v === null || String(v).trim() === '' ? undefined : String(v));
