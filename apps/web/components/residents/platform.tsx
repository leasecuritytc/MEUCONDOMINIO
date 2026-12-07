'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ResidentSignupSettings } from '@s3c/contracts';
import { Alert } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

const fmt = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' });

/** Superadmin libera (ou bloqueia) o cadastro de moradores por link no condomínio criado pela ficha. */
export function ResidentSignupToggle({ tenantId, initial }: { tenantId: string; initial: ResidentSignupSettings }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = async () => {
    setBusy(true);
    setError(null);
    const r = await bff<ResidentSignupSettings>('POST', `platform/tenants/${tenantId}/resident-signup`, { enabled: !s.enabled });
    setBusy(false);
    if (r.ok) {
      setS(r.data);
      router.refresh();
    } else setError(r.error.message);
  };
  return (
    <section
      aria-labelledby="h-moradores"
      className="mt-4 flex flex-col gap-3 rounded-2xl border-b-4 border-gold bg-brand p-5 text-brand-ink shadow-md sm:flex-row sm:items-center"
    >
      <div className="flex-1">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold">Etapa 2 · Link dos moradores</p>
        <h2 id="h-moradores" className="text-lg font-semibold">
          {s.enabled ? 'Cadastro de moradores liberado' : 'Liberar o cadastro de moradores por link'}
        </h2>
        <p className="text-sm text-brand-ink/85">
          {s.enabled
            ? `Liberado em ${fmt(s.enabledAt!)}. O síndico e a administração já geram os links em Cadastro, Link dos moradores.`
            : 'Depois de liberar, o síndico e a administração geram links (geral ou por bloco, com QR) e aprovam cada cadastro.'}
        </p>
        {error && (
          <div className="mt-2">
            <Alert kind="error">{error}</Alert>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={s.enabled}
        className={`inline-flex h-12 items-center justify-center rounded-lg px-5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-brand ${
          s.enabled ? 'border border-brand-ink/40 text-brand-ink hover:bg-white/10' : 'bg-gold text-brand hover:brightness-105'
        }`}
      >
        {busy ? 'Salvando…' : s.enabled ? 'Bloquear novos cadastros' : 'Liberar para o síndico'}
      </button>
    </section>
  );
}
