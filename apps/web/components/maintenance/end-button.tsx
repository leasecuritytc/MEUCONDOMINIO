'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Field, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

/** Encerrar (nada é apagado): pede o motivo e registra data e motivo. */
export function EndButton({ path, label = 'Encerrar' }: { path: string; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | undefined>();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await bff('POST', path, { reason: String(new FormData(e.currentTarget).get('reason') ?? '') });
    if (!r.ok) return setError(r.error.fields?.reason ?? r.error.message);
    router.refresh();
  }
  if (!open)
    return (
      <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>
        {label}
      </button>
    );
  return (
    <form onSubmit={submit} noValidate className="mt-2 flex flex-wrap items-end gap-2">
      <Field name="reason" label="Motivo" error={error} className="min-w-[14rem] flex-1" autoFocus />
      <button className={buttonPrimary}>Confirmar</button>
      <button type="button" className={buttonSecondary} onClick={() => setOpen(false)}>
        Voltar
      </button>
    </form>
  );
}
