'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { PendingFine } from '@s3c/contracts';
import { Alert, Field, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';
import { brl } from './common';

/** Multas mantidas no M04, prontas para virar cobrança. O autor da reclamação nunca aparece. */
export function FinesPanel({ fines, defaultDue }: { fines: PendingFine[]; defaultDue: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (fines.length === 0) return null;
  async function bill(id: string, due: string) {
    setBusy(id);
    const r = await bff('POST', `finance/fines/${id}/bill`, { dueDate: due });
    setBusy(null);
    if (!r.ok) return setError(r.error.message);
    router.refresh();
  }
  return (
    <section aria-labelledby="multas" className="rounded-xl border border-ink-muted/20 bg-surface p-4">
      <h2 id="multas" className="mb-3 text-lg font-semibold">
        Multas para cobrar ({fines.length})
      </h2>
      {error && <Alert kind="error">{error}</Alert>}
      <ul className="space-y-3">
        {fines.map((f) => (
          <li key={f.sanctionId} className="flex flex-wrap items-end gap-3 border-t border-ink-muted/15 pt-3 first:border-0 first:pt-0">
            <div className="min-w-[10rem] flex-1">
              <p className="font-medium">{f.unitLabel}</p>
              <p className="text-sm text-ink-muted">
                {brl(f.amountCents)} · {f.payerName ?? 'sem responsável financeiro'}
              </p>
            </div>
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void bill(f.sanctionId, String(new FormData(e.currentTarget).get('due')));
              }}
            >
              <Field name="due" type="date" defaultValue={defaultDue} label="Vencimento" />
              <button className={buttonSecondary} disabled={busy === f.sanctionId}>
                Lançar multa
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
