import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** Valida o corpo com o schema Zod compartilhado; erro 400 com mensagens por campo. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  throw new BadRequestException({ code: 'VALIDATION', message: 'Confira os campos destacados', fields });
}
