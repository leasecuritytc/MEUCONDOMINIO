import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { WO_ORIGIN_LABELS, WO_STATUS_LABELS, APPROVAL_LEVEL_LABELS, type SupplierView, type WorkOrderDetail } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { Alert } from '@/components/ui/field';
import { WoBadge, brl, dateTime, day } from '@/components/maintenance/common';
import { WoActions } from '@/components/maintenance/wo-actions';
import { AssignPanel } from '@/components/maintenance/assigned-actions';
import type { AssigneeOption } from '@s3c/contracts';
import { apiGet } from '@/lib/api';
import { requireMaintenance } from '@/lib/maintenance-guard';

export const metadata: Metadata = { title: 'Ordem de serviço — S3C Condo' };
export const dynamic = 'force-dynamic';

export default async function WorkOrderPage({ params, searchParams }: { params: { id: string }; searchParams: { garantia?: string } }) {
  await requireMaintenance(`/manutencao/ordens/${params.id}`);
  const [r, sup, asg] = await Promise.all([apiGet<WorkOrderDetail>(`/maintenance/work-orders/${params.id}`), apiGet<SupplierView[]>('/maintenance/suppliers'), apiGet<{ current: AssigneeOption | null; options: AssigneeOption[] }>(`/maintenance/work-orders/${params.id}/assignees`)]);
  if (!r.ok) redirect('/manutencao/ordens');
  const w = r.data;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-5 px-4 py-8">
      <PageHeader title={`OS ${w.protocol} · ${w.title}`} subtitle={`${WO_ORIGIN_LABELS[w.origin]}${w.assetName ? ` · ${w.assetName}` : ''}`} back="/manutencao/ordens" />
      {(searchParams.garantia || w.inWarranty) && <Alert kind="info">Ativo em garantia: o serviço anterior ainda está no prazo. Acione o mesmo fornecedor, sem custo.</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <WoBadge status={w.status} />
        <span className="text-sm text-ink-muted">
          {w.supplierName ?? 'sem fornecedor'}
          {w.estimatedCents ? ` · estimado ${brl(w.estimatedCents)}` : ''}
          {w.approvedCents ? ` · aprovado ${brl(w.approvedCents)}${w.approvalLevel ? ` (${APPROVAL_LEVEL_LABELS[w.approvalLevel]})` : ''}` : ''}
          {w.scheduledFor ? ` · visita ${dateTime(w.scheduledFor)}` : ''}
          {w.warrantyUntil ? ` · garantia até ${day(w.warrantyUntil)}` : ''}
          {w.rating ? ` · nota ${w.rating} de 5` : ''}
        </span>
      </div>
      {w.description && <p className="whitespace-pre-line text-sm">{w.description}</p>}
      {w.ticketProtocol && <p className="text-sm text-ink-muted">Ligada ao chamado {w.ticketProtocol}. Ao aceitar o serviço, o chamado é resolvido.</p>}
      {w.blockedOverride && <Alert kind="info">Fornecedor com documento vencido liberado pelo síndico: {w.blockedOverride}</Alert>}
      {w.rejectionReason && w.status === 'rejected' && <Alert kind="error">Serviço recusado: {w.rejectionReason}</Alert>}
      {w.cancelReason && <Alert kind="error">Cancelada: {w.cancelReason}</Alert>}
      <WoActions wo={w} suppliers={(sup.ok ? sup.data : []).map((s) => ({ id: s.id, name: s.name }))} />
      {asg.ok && !['accepted', 'cancelled'].includes(w.status) && <AssignPanel woId={w.id} current={asg.data.current} options={asg.data.options} />}
      <section aria-labelledby="historico">
        <h2 id="historico" className="mb-2 text-lg font-semibold">Histórico</h2>
        <ol className="space-y-1 text-sm">
          {w.events.map((e, i) => (
            <li key={i}>
              <span className="text-ink-muted">{dateTime(e.at)}</span> · {e.actor ?? 'Sistema'} · {e.to ? WO_STATUS_LABELS[e.to as keyof typeof WO_STATUS_LABELS] ?? e.to : e.kind}
              {e.note && e.kind !== 'quote_added' && e.kind !== 'quote_selected' ? `: ${e.note}` : ''}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
