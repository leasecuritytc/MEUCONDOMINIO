'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { clearAll, claimOwner, dismissRejected, flush, onChange, pending, rejected, type RejectedAction } from '@/lib/field/store';
import { FIELD_ACTION_LABELS } from '@s3c/contracts';

/** Casca do app de campo: registra o service worker, reenvia a fila e mostra a situação da conexão. */
export function FieldShell({ ownerKey, tenantName, children }: { ownerKey: string; tenantName: string; children: ReactNode }) {
  const [online, setOnline] = useState(true);
  const [count, setCount] = useState(0);
  const [bad, setBad] = useState<RejectedAction[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setOnline(navigator.onLine);
    const refresh = async () => { setCount((await pending()).length); setBad(await rejected()); };
    const sync = async () => { const n = await flush(); if (n > 0) setMsg(`${n} ${n === 1 ? 'ação enviada' : 'ações enviadas'} com a volta do sinal.`); };
    void claimOwner(ownerKey).then(refresh).then(sync);
    const off = onChange(() => void refresh());
    const up = () => { setOnline(true); void sync(); };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    const t = setInterval(() => void sync(), 30_000);
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js', { scope: '/campo' }).then(() => navigator.serviceWorker.ready).then((r) => r.active?.postMessage({ type: 'warm' })).catch(() => {});
    return () => { off(); window.removeEventListener('online', up); window.removeEventListener('offline', down); clearInterval(t); };
  }, [ownerKey]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col">
      <header className="sticky top-0 z-10 border-b border-ink-muted/15 bg-surface px-4 py-3">
        <p className="text-xs text-ink-muted">{tenantName}</p>
        <h1 className="text-lg font-semibold">MEUCONDOMINIO Campo</h1>
        {(!online || count > 0) && (
          <p role="status" className="mt-2 rounded-lg bg-warning/15 px-3 py-2 text-sm">
            <span aria-hidden="true">{online ? '⟳ ' : '⚠ '}</span>
            {!online ? 'Sem conexão. Você pode continuar: o que fizer fica guardado neste aparelho.' : 'Enviando o que ficou guardado…'}
            {count > 0 && ` ${count} ${count === 1 ? 'ação aguarda' : 'ações aguardam'} envio.`}
          </p>
        )}
        {msg && online && count === 0 && <p role="status" className="mt-2 rounded-lg bg-success/10 px-3 py-2 text-sm"><span aria-hidden="true">✓ </span>{msg}</p>}
        {bad.length > 0 && (
          <ul className="mt-2 space-y-2" aria-label="Ações recusadas">
            {bad.map((b) => (
              <li key={b.id} role="alert" className="rounded-lg border border-danger/40 px-3 py-2 text-sm">
                <p><span aria-hidden="true">⚠ </span><strong>{FIELD_ACTION_LABELS[b.action]}</strong> na OS “{b.woTitle}” não foi aceita: {b.error}</p>
                <button type="button" className="mt-1 min-h-[44px] text-primary underline" onClick={() => void dismissRejected(b.id!)}>Entendi</button>
              </li>
            ))}
          </ul>
        )}
      </header>
      <main className="flex-1 space-y-4 px-4 py-4 pb-24">{children}</main>
      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-10 border-t border-ink-muted/15 bg-surface">
        <div className="mx-auto flex max-w-xl">
          <Link href="/campo" className="flex min-h-[56px] flex-1 items-center justify-center text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Hoje</Link>
          <form method="post" action="/api/auth/logout" className="flex flex-1" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; void clearAll(true).finally(() => f.submit()); }}>
            <button className="min-h-[56px] flex-1 text-sm font-medium text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Sair</button>
          </form>
        </div>
      </nav>
    </div>
  );
}
