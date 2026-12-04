import type { Metadata } from 'next';
import { DOCUMENT_KIND_LABELS, type AssetView, type DocumentView, type SupplierView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { DocBadge, day } from '@/components/maintenance/common';
import { EndButton } from '@/components/maintenance/end-button';
import { DocumentForm } from '@/components/maintenance/forms';
import { apiGet } from '@/lib/api';
import { requireMaintenance } from '@/lib/maintenance-guard';

export const metadata: Metadata = { title: 'Conformidade — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function CompliancePage() {
  await requireMaintenance('/manutencao/conformidade');
  const [docs, assets, sup] = await Promise.all([apiGet<DocumentView[]>('/maintenance/documents'), apiGet<AssetView[]>('/maintenance/assets'), apiGet<SupplierView[]>('/maintenance/suppliers')]);
  const list = docs.ok ? docs.data : [];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Conformidade" subtitle="AVCB, laudos, ART, certificados e contratos, do que vence primeiro" back="/manutencao" />
      <DocumentForm assets={assets.ok ? assets.data : []} suppliers={sup.ok ? sup.data : []} />
      {list.length === 0 && <p className="text-sm text-ink-muted">Nenhum documento cadastrado.</p>}
      <ul className="space-y-2">
        {list.map((d) => (
          <li key={d.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{d.title}</p>
              <DocBadge status={d.status} daysLeft={d.daysLeft} />
            </div>
            <p className="text-sm text-ink-muted">
              {DOCUMENT_KIND_LABELS[d.kind]} · vale até {day(d.expiresAt)}
              {d.assetName ? ` · ${d.assetName}` : ''}
              {d.supplierName ? ` · ${d.supplierName}` : ''}
            </p>
            <EndButton path={`maintenance/documents/${d.id}/end`} label="Substituir/encerrar" />
          </li>
        ))}
      </ul>
    </main>
  );
}
