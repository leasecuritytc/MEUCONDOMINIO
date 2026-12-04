import type { Metadata } from 'next';
import type { SupplierView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { EndButton } from '@/components/maintenance/end-button';
import { SupplierForm } from '@/components/maintenance/forms';
import { apiGet } from '@/lib/api';
import { requireMaintenance } from '@/lib/maintenance-guard';

export const metadata: Metadata = { title: 'Fornecedores — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function SuppliersPage() {
  await requireMaintenance('/manutencao/fornecedores');
  const r = await apiGet<SupplierView[]>('/maintenance/suppliers');
  const list = r.ok ? r.data : [];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Fornecedores" subtitle="Empresas e autônomos, com nota e situação dos documentos" back="/manutencao" />
      <SupplierForm />
      {list.length === 0 && <p className="text-sm text-ink-muted">Nenhum fornecedor cadastrado.</p>}
      <ul className="space-y-2">
        {list.map((s) => (
          <li key={s.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{s.name}</p>
              {s.blocked && <span className="rounded-full bg-danger/15 px-2.5 py-0.5 text-xs font-semibold text-danger"><span aria-hidden="true">⚠ </span>Bloqueado: {s.blockReason}</span>}
            </div>
            <p className="text-sm text-ink-muted">
              {s.document} · {s.ratingAvg === null ? 'sem avaliações' : `nota ${s.ratingAvg} de 5 (${s.ratingCount})`}
              {s.specialties.length ? ` · ${s.specialties.join(', ')}` : ''}
              {s.phone ? ` · ${s.phone}` : ''}
            </p>
            <EndButton path={`maintenance/suppliers/${s.id}/end`} />
          </li>
        ))}
      </ul>
    </main>
  );
}
