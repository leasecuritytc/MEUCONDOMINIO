import type { Metadata } from 'next';
import type { AssetView, SupplierView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { WorkOrderForm } from '@/components/maintenance/forms';
import { apiGet } from '@/lib/api';
import { requireMaintenance } from '@/lib/maintenance-guard';

export const metadata: Metadata = { title: 'Nova OS — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Nova ordem de serviço. Com ?chamado=<id>&titulo=..., nasce ligada ao chamado (concluir a OS resolve o chamado). */
export default async function NewWorkOrderPage({ searchParams }: { searchParams: { chamado?: string; titulo?: string } }) {
  await requireMaintenance('/manutencao/ordens/nova');
  const [assets, sup] = await Promise.all([apiGet<AssetView[]>('/maintenance/assets'), apiGet<SupplierView[]>('/maintenance/suppliers')]);
  const ticketId = searchParams.chamado && /^[0-9a-f-]{36}$/i.test(searchParams.chamado) ? searchParams.chamado : undefined;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Nova ordem de serviço" back="/manutencao/ordens" />
      <WorkOrderForm assets={assets.ok ? assets.data : []} suppliers={sup.ok ? sup.data : []} ticketId={ticketId} ticketTitle={ticketId ? searchParams.titulo?.slice(0, 120) : undefined} />
    </main>
  );
}
