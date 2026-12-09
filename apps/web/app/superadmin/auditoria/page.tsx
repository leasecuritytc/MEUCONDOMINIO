import type { Metadata } from 'next';
import Link from 'next/link';
import { AUDIT_RETENTION_YEARS, formatDateBR, formatDateTimeBR } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { VerifyButton } from '@/components/lgpd/forms';
import { platformGet, requireSuperadmin } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Auditoria — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

interface Row { id: string; chain: string; seq: number; occurredAt: string; tenantId: string | null; action: string; resourceType: string | null; resourceId: string | null; outcome: string; actorUserId: string | null; actorRoles: string[]; ip: string | null }
interface Stats { total: number; chains: number; oldest: string | null }

const FIELDS = ['action', 'tenantId', 'actor', 'outcome', 'from', 'to'] as const;

export default async function AuditPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await requireSuperadmin(); // auditoria nunca é delegável (ADR-0022)
  const qs = new URLSearchParams();
  for (const k of FIELDS) if (searchParams[k]) qs.set(k, searchParams[k]!);
  const q = qs.toString();
  const [rows, stats] = await Promise.all([platformGet<Row[]>(`/platform/audit${q ? `?${q}` : ''}`, '/superadmin/auditoria'), platformGet<Stats>('/platform/audit/stats', '/superadmin/auditoria')]);
  const input = 'h-11 w-full rounded-lg border border-ink-muted/30 bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  return (
    <main className="mx-auto min-h-dvh w-full max-w-6xl space-y-6 px-4 py-8">
      <PageHeader title="Auditoria" subtitle="Registro imutável, visível só para o superadmin" back="/superadmin" />
      <p className="text-sm text-ink-muted">
        {stats.total} registros em {stats.chains} cadeias{stats.oldest ? `, o mais antigo de ${formatDateBR(stats.oldest)}` : ''}. Guarda mínima: {AUDIT_RETENTION_YEARS} anos; nada é apagado nem alterado.
      </p>
      <VerifyButton />
      <form method="get" className="grid gap-3 rounded-xl border border-ink-muted/20 bg-surface p-4 sm:grid-cols-3">
        <div><label htmlFor="action" className="mb-1 block text-sm font-medium">Ação começa com</label><input id="action" name="action" defaultValue={searchParams.action} placeholder="finance." className={input} /></div>
        <div><label htmlFor="tenantId" className="mb-1 block text-sm font-medium">Condomínio (id)</label><input id="tenantId" name="tenantId" defaultValue={searchParams.tenantId} className={input} /></div>
        <div><label htmlFor="actor" className="mb-1 block text-sm font-medium">Usuário (id)</label><input id="actor" name="actor" defaultValue={searchParams.actor} className={input} /></div>
        <div><label htmlFor="outcome" className="mb-1 block text-sm font-medium">Resultado</label>
          <select id="outcome" name="outcome" defaultValue={searchParams.outcome ?? ''} className={input}><option value="">Todos</option><option value="success">Sucesso</option><option value="denied">Negado</option><option value="error">Erro</option></select></div>
        <div><label htmlFor="from" className="mb-1 block text-sm font-medium">De</label><input id="from" name="from" type="date" defaultValue={searchParams.from} className={input} /></div>
        <div><label htmlFor="to" className="mb-1 block text-sm font-medium">Até</label><input id="to" name="to" type="date" defaultValue={searchParams.to} className={input} /></div>
        <div className="flex flex-wrap gap-2 sm:col-span-3">
          <button className="inline-flex h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Filtrar</button>
          <Link href="/superadmin/auditoria" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm">Limpar</Link>
          <a href={`/api/bff/platform/audit/export${q ? `?${q}` : ''}`} download="auditoria.csv" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm">Exportar CSV (até 500)</a>
        </div>
      </form>
      <div className="overflow-x-auto rounded-xl bg-surface">
        <table className="w-full min-w-[760px] text-left text-sm">
          <caption className="sr-only">Registros de auditoria, do mais recente ao mais antigo</caption>
          <thead className="border-b border-ink-muted/15 text-ink-muted">
            <tr>
              <th scope="col" className="p-3 font-medium">Quando</th>
              <th scope="col" className="p-3 font-medium">Ação</th>
              <th scope="col" className="p-3 font-medium">Recurso</th>
              <th scope="col" className="p-3 font-medium">Resultado</th>
              <th scope="col" className="p-3 font-medium">Papéis</th>
              <th scope="col" className="p-3 font-medium">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-muted/10">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="p-3 tabular-nums">{formatDateTimeBR(r.occurredAt)}</td>
                <td className="p-3 font-medium">{r.action}</td>
                <td className="p-3">{r.resourceType ?? '—'}</td>
                <td className="p-3"><span aria-hidden="true">{r.outcome === 'success' ? '✓ ' : '⚠ '}</span>{r.outcome === 'success' ? 'Sucesso' : r.outcome === 'denied' ? 'Negado' : 'Erro'}</td>
                <td className="p-3">{r.actorRoles.join(', ') || 'sistema'}</td>
                <td className="p-3 tabular-nums">{r.ip || '—'}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="p-3 text-ink-muted">Nenhum registro com esses filtros.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}
