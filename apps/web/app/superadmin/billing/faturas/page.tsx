import type { Metadata } from 'next';
import Link from 'next/link';
import { NFSE_STATUS_LABELS, type InvoiceView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { ActionButton, ReasonButton } from '@/components/billing/forms';
import { InvBadge, brl, day } from '@/components/billing/common';
import { platformGet } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Faturas — Meu Condomínio' };
export const dynamic = 'force-dynamic';

const FILTERS = [['', 'Todas'], ['open', 'Em aberto'], ['overdue', 'Em atraso'], ['draft', 'Rascunhos'], ['paid', 'Pagas']] as const;

export default async function InvoicesPage({ searchParams }: { searchParams: { status?: string } }) {
  const status = searchParams.status && /^[a-z_]+$/.test(searchParams.status) ? searchParams.status : '';
  const list = await platformGet<InvoiceView[]>(`/platform/billing/invoices${status ? `?status=${status}` : ''}`, '/superadmin/billing/faturas');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl space-y-4 px-4 py-8">
      <PageHeader title="Faturas da plataforma" back="/superadmin/billing" />
      <nav aria-label="Filtro" className="flex flex-wrap gap-2">
        {FILTERS.map(([k, l]) => (
          <Link key={k} href={k ? `?status=${k}` : '?'} aria-current={status === k ? 'page' : undefined} className={`flex min-h-[44px] items-center rounded-lg border px-4 text-sm ${status === k ? 'border-primary font-semibold' : 'border-ink-muted/30'}`}>
            {l}
          </Link>
        ))}
      </nav>
      <ActionButton path="platform/billing/nfse/run" label="Emitir NFS-e pendentes" />
      <ul className="space-y-2">
        {list.map((i) => (
          <li key={i.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {i.tenantName} · {i.cycle}
                {i.kind === 'complement' && ' (complementar)'}
              </p>
              <InvBadge status={i.status} />
            </div>
            <p className="text-sm tabular-nums">{brl(i.totalCents)} · vence {day(i.dueDate)}</p>
            <ul className="mt-1 text-sm text-ink-muted">
              {i.lines.map((l, n) => (
                <li key={n} className="flex justify-between gap-2"><span>{l.label}</span><span className="tabular-nums">{brl(l.totalCents)}</span></li>
              ))}
            </ul>
            {!['draft', 'cancelled'].includes(i.status) && (
              <p className="text-sm">
                NFS-e: {NFSE_STATUS_LABELS[i.nfseStatus] ?? i.nfseStatus}
                {i.nfseNumber ? ` nº ${i.nfseNumber}` : ''}
                {i.nfsePdfUrl && <> · <a className="underline" href={i.nfsePdfUrl} target="_blank" rel="noreferrer">PDF</a></>}
              </p>
            )}
            {i.nfseError && <p role="alert" className="text-sm text-danger">NFS-e: {i.nfseError}</p>}
            {i.issueError && <p role="alert" className="text-sm text-danger">Falha ao emitir: {i.issueError}</p>}
            {i.cancelReason && <p className="text-sm">Motivo: {i.cancelReason}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {i.status === 'draft' && <ActionButton path={`platform/billing/invoices/${i.id}/issue`} label="Emitir" kind="primary" />}
              {['paid', 'paid_late'].includes(i.status) && ['pending', 'error'].includes(i.nfseStatus) && <ActionButton path={`platform/billing/invoices/${i.id}/nfse`} label="Emitir NFS-e" />}
              {i.invoiceUrl && <a className="text-sm underline" href={i.invoiceUrl} target="_blank" rel="noreferrer">Abrir fatura</a>}
              {!['cancelled', 'credited'].includes(i.status) && <ReasonButton path={`platform/billing/invoices/${i.id}/cancel`} label={i.status === 'paid' || i.status === 'paid_late' ? 'Creditar' : 'Cancelar'} />}
            </div>
          </li>
        ))}
        {list.length === 0 && <li className="text-sm text-ink-muted">Nenhuma fatura.</li>}
      </ul>
    </main>
  );
}
