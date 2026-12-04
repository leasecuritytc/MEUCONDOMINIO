import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CHARGE_KIND_LABELS, SPLIT_METHOD_LABELS, type ChargeView, type ConnectionView, type CurrentTenantResponse, type PeriodPreview } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { PeriodBadge, brl, day } from '@/components/finance/common';
import { PeriodActions } from '@/components/finance/period-actions';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Competência — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function PeriodPage({ params }: { params: { id: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('finance.manage')) redirect('/inicio');
  const [pv, ch, conn] = await Promise.all([
    apiGet<PeriodPreview>(`/finance/periods/${params.id}/preview`),
    apiGet<ChargeView[]>(`/finance/charges?periodId=${params.id}`),
    apiGet<ConnectionView>('/finance/connection'),
  ]);
  if (!pv.ok) redirect('/financeiro/competencias');
  const p = pv.data.period;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title={`${p.competence} · ${p.description}`} subtitle={`${CHARGE_KIND_LABELS[p.kind]} · ${SPLIT_METHOD_LABELS[p.method]} · ${brl(p.totalCents)} · vence ${day(p.dueDate)}`} back="/financeiro/competencias" />
      <PeriodBadge status={p.status} />
      <PeriodActions preview={pv.data} charges={ch.ok ? ch.data : []} connected={conn.ok && conn.data.status === 'connected'} />
    </main>
  );
}
