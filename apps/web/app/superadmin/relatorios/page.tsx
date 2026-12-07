import type { Metadata } from 'next';
import Link from 'next/link';
import {
  REPORT_KIND_LABELS,
  REPORT_STATUS_LABELS,
  formatDateBR,
  formatDateTimeBR,
  type PlatformReportRequestView,
  type PlatformTenantListItem,
  type ReportDocumentSummary,
} from '@s3c/contracts';
import { ReportGenerateForm, ReportRequestActions } from '@/components/reports/forms';
import { PageHeader } from '@/components/shell/page-header';
import { platformGet, requireSuperadmin } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Relatórios e documentação — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

const day = (d: string) => d.split('-').reverse().join('/');
const FILTERS = [
  { v: 'open', label: 'Em aberto' },
  { v: 'delivered', label: 'Entregues' },
  { v: 'rejected', label: 'Recusadas' },
  { v: 'cancelled', label: 'Canceladas' },
];

/** Relatórios e documentação sob solicitação: só o superadmin único gera e lê (ADR-0022). */
export default async function PlatformReportsPage({ searchParams }: { searchParams: { status?: string; gerar?: string } }) {
  await requireSuperadmin();
  const status = FILTERS.some((f) => f.v === searchParams.status) ? searchParams.status! : 'open';
  const [requests, docs, tenants] = await Promise.all([
    platformGet<PlatformReportRequestView[]>(`/platform/reports/requests?status=${status}`, '/superadmin/relatorios'),
    platformGet<ReportDocumentSummary[]>('/platform/reports/documents', '/superadmin/relatorios'),
    platformGet<PlatformTenantListItem[]>('/platform/tenants', '/superadmin/relatorios'),
  ]);
  const preset = searchParams.gerar ? requests.find((r) => r.id === searchParams.gerar) : undefined;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-8 px-4 py-8">
      <PageHeader title="Relatórios e documentação" subtitle="O condomínio solicita; só você gera e lê" back="/superadmin" />

      <section aria-labelledby="solicitacoes" className="space-y-3">
        <h2 id="solicitacoes" className="text-lg font-semibold">Solicitações dos condomínios</h2>
        <nav aria-label="Filtrar solicitações" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Link
              key={f.v}
              href={`/superadmin/relatorios?status=${f.v}`}
              aria-current={f.v === status ? 'page' : undefined}
              className={`inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-medium ${f.v === status ? 'border-primary bg-primary/5 text-primary' : 'border-ink-muted/30 hover:border-primary'}`}
            >
              {f.label}
            </Link>
          ))}
        </nav>
        <ul className="space-y-2">
          {requests.map((r) => (
            <li key={r.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
              <p className="font-medium">
                {r.tenantName} · {REPORT_KIND_LABELS[r.kind].title}
              </p>
              <p className="text-sm text-ink-muted">
                {REPORT_STATUS_LABELS[r.status]} · período {day(r.periodFrom)} a {day(r.periodTo)} · pedido por {r.requestedByName} em {formatDateTimeBR(r.requestedAt)}
                {r.documents > 0 ? ` · ${r.documents} documento(s) gerado(s)` : ''}
              </p>
              <p className="mt-1 text-sm">Finalidade: {r.purpose}</p>
              {r.closeNote && <p className="mt-1 text-sm text-ink-muted">Encerramento: {r.closeNote}</p>}
              {(r.status === 'requested' || r.status === 'in_progress') && (
                <>
                  <Link href={`/superadmin/relatorios?gerar=${r.id}#gerar`} className="mt-2 inline-flex min-h-[44px] items-center text-sm font-medium text-primary hover:underline">
                    Gerar documento desta solicitação
                  </Link>
                  <ReportRequestActions id={r.id} status={r.status} documents={r.documents} />
                </>
              )}
            </li>
          ))}
          {requests.length === 0 && <li className="text-sm text-ink-muted">Nenhuma solicitação nesta situação.</li>}
        </ul>
      </section>

      <section id="gerar" aria-labelledby="gerar-titulo" className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
        <h2 id="gerar-titulo" className="text-lg font-semibold">
          {preset ? `Gerar documento: ${preset.tenantName}` : 'Gerar documento por iniciativa própria'}
        </h2>
        <p className="text-sm text-ink-muted">
          O documento é um instantâneo imutável, só com números agregados (sem nome, CPF, e-mail ou telefone), e cada abertura fica registrada na auditoria.
        </p>
        <ReportGenerateForm
          key={preset?.id ?? 'livre'}
          tenants={tenants.filter((t) => t.status !== 'cancelled').map((t) => ({ id: t.id, name: t.legalName }))}
          preset={preset ? { requestId: preset.id, tenantId: preset.tenantId, kind: preset.kind, periodFrom: preset.periodFrom, periodTo: preset.periodTo } : undefined}
        />
      </section>

      <section aria-labelledby="documentos" className="space-y-3">
        <h2 id="documentos" className="text-lg font-semibold">Documentos gerados</h2>
        <ul className="space-y-2">
          {docs.map((d) => (
            <li key={d.id}>
              <Link href={`/superadmin/relatorios/${d.id}`} className="block rounded-xl border border-ink-muted/20 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <span className="block font-medium">
                  {d.tenantName} · {REPORT_KIND_LABELS[d.kind].title}
                </span>
                <span className="block text-sm text-ink-muted">
                  {day(d.periodFrom)} a {day(d.periodTo)} · gerado em {formatDateBR(d.generatedAt)} por {d.generatedByName}
                </span>
              </Link>
            </li>
          ))}
          {docs.length === 0 && <li className="text-sm text-ink-muted">Nenhum documento gerado ainda.</li>}
        </ul>
      </section>
    </main>
  );
}
