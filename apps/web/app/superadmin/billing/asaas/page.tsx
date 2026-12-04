import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { AsaasConfigForm } from '@/components/billing/forms';
import { platformGet } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Conta Asaas da SECURITY3C — Meu Condomínio' };
export const dynamic = 'force-dynamic';

interface Cfg { configured: boolean; environment?: string; keyLast4?: string; accountCnpj?: string; updatedAt?: string }

export default async function PlatformAsaasPage() {
  const c = await platformGet<Cfg>('/platform/billing/asaas', '/superadmin/billing/asaas');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl space-y-6 px-4 py-8">
      <PageHeader title="Conta Asaas da SECURITY3C" subtitle="Recebe as mensalidades dos condomínios e emite a NFS-e" back="/superadmin/billing" />
      {c.configured ? (
        <p className="rounded-xl border border-ink-muted/20 bg-surface p-4 text-sm">
          <span aria-hidden="true">✓ </span>Conectada ({c.environment}). Chave terminada em <strong>{c.keyLast4}</strong>. CNPJ {c.accountCnpj}.
        </p>
      ) : (
        <p className="text-sm text-ink-muted">Ainda não configurada. Sem ela, as faturas ficam em rascunho.</p>
      )}
      <AsaasConfigForm configured={c.configured} />
    </main>
  );
}
