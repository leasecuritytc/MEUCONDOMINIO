import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { REPORT_KIND_LABELS, REPORT_STATUS_LABELS, formatDateTimeBR, type CurrentTenantResponse, type ReportRequestView } from '@s3c/contracts';
import { ReportCancelButton, ReportRequestForm } from '@/components/reports/forms';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Relatórios e documentação — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

const day = (d: string) => d.split('-').reverse().join('/');

/** O condomínio solicita relatório ou documentação; a SECURITY3C prepara e entrega (ADR-0022). */
export default async function ReportsPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('report.request')) redirect('/inicio');
  const list = await apiGet<ReportRequestView[]>('/reports/requests');
  const rows = list.ok ? list.data : [];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="Relatórios e documentação" subtitle={me.data.tenant?.legalName} />
      <p className="text-sm text-ink-muted">
        Precisa de um relatório para consultoria, assembleia, banco ou seguradora? Solicite aqui. A SECURITY3C prepara o documento e entrega a você; a situação do pedido fica registrada nesta página.
      </p>
      <ReportRequestForm />
      <section aria-labelledby="minhas" className="space-y-2">
        <h2 id="minhas" className="text-lg font-semibold">Solicitações</h2>
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
              <p className="font-medium">{REPORT_KIND_LABELS[r.kind].title}</p>
              <p className="text-sm text-ink-muted">
                <strong className="text-ink">{REPORT_STATUS_LABELS[r.status]}</strong> · período {day(r.periodFrom)} a {day(r.periodTo)} · pedido por {r.requestedByName} em {formatDateTimeBR(r.requestedAt)}
              </p>
              <p className="mt-1 text-sm">Finalidade: {r.purpose}</p>
              {r.closeNote && (
                <p className="mt-1 text-sm text-ink-muted">
                  {r.closedAt ? `${formatDateTimeBR(r.closedAt)}: ` : ''}
                  {r.closeNote}
                </p>
              )}
              {r.status === 'requested' && <ReportCancelButton id={r.id} />}
            </li>
          ))}
          {rows.length === 0 && <li className="text-sm text-ink-muted">Nenhuma solicitação ainda.</li>}
        </ul>
      </section>
    </main>
  );
}
