'use client';

import { useState } from 'react';
import type { UserSession } from '@s3c/contracts';
import { Alert, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

export function SessionsList({ initial }: { initial: UserSession[] }) {
  const [items, setItems] = useState(initial);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function reload() {
    const r = await bff<UserSession[]>('GET', 'me/sessions');
    if (r.ok) setItems(r.data);
  }

  async function end(id: string) {
    setBusy(true);
    const r = await bff<null>('DELETE', `me/sessions/${id}`);
    setBusy(false);
    setMsg(r.ok ? { kind: 'success', text: 'Sessão encerrada.' } : { kind: 'error', text: r.error.message });
    await reload();
  }

  async function endOthers() {
    setBusy(true);
    const r = await bff<null>('POST', 'me/sessions/end-others');
    setBusy(false);
    setMsg(r.ok ? { kind: 'success', text: 'As outras sessões foram encerradas.' } : { kind: 'error', text: r.error.message });
    await reload();
  }

  const others = items.filter((s) => !s.current).length;
  return (
    <div className="space-y-4">
      <div aria-live="polite">{msg && <Alert kind={msg.kind}>{msg.text}</Alert>}</div>
      <ul className="divide-y divide-ink-muted/15 rounded-xl bg-surface">
        {items.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
            <div>
              <p className="font-medium">
                {s.current ? 'Este dispositivo' : 'Outro dispositivo'} · IP {s.ipAddress}
              </p>
              <p className="text-sm text-ink-muted">
                Entrou em {fmt(s.startedAt)} · último uso {fmt(s.lastAccessAt)}
              </p>
            </div>
            {!s.current && (
              <button type="button" disabled={busy} onClick={() => end(s.id)} className={buttonSecondary}>
                Encerrar
              </button>
            )}
          </li>
        ))}
      </ul>
      {others > 0 && (
        <button type="button" disabled={busy} onClick={endOthers} className={buttonSecondary}>
          Encerrar todas as outras ({others})
        </button>
      )}
    </div>
  );
}
