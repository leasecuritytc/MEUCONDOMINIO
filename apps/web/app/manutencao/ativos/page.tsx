import type { Metadata } from 'next';
import { ASSET_CATEGORY_LABELS, type AssetView, type SupplierView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { DocBadge, day } from '@/components/maintenance/common';
import { EndButton } from '@/components/maintenance/end-button';
import { AssetForm } from '@/components/maintenance/forms';
import { apiGet } from '@/lib/api';
import { requireMaintenance } from '@/lib/maintenance-guard';

export const metadata: Metadata = { title: 'Ativos — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function AssetsPage() {
  await requireMaintenance('/manutencao/ativos');
  const [assets, sup] = await Promise.all([apiGet<AssetView[]>('/maintenance/assets'), apiGet<SupplierView[]>('/maintenance/suppliers')]);
  const list = assets.ok ? assets.data : [];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Ativos" subtitle="Equipamentos e sistemas do condomínio" back="/manutencao" />
      <AssetForm suppliers={sup.ok ? sup.data : []} />
      {list.length === 0 && <p className="text-sm text-ink-muted">Nenhum ativo cadastrado. Cadastre o primeiro e crie o plano pelos modelos.</p>}
      <ul className="space-y-2">
        {list.map((a) => (
          <li key={a.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{a.name}</p>
              {a.worstDocument && <DocBadge status={a.worstDocument} />}
            </div>
            <p className="text-sm text-ink-muted">
              {ASSET_CATEGORY_LABELS[a.category]}
              {a.location ? ` · ${a.location}` : ''} · {a.openOrders} OS em aberto{a.nextDue ? ` · próxima preventiva ${day(a.nextDue)}` : ''}
              {a.defaultSupplierName ? ` · ${a.defaultSupplierName}` : ''}
              {a.publicVisible ? ' · visível ao morador' : ''}
            </p>
            <EndButton path={`maintenance/assets/${a.id}/end`} />
          </li>
        ))}
      </ul>
    </main>
  );
}
