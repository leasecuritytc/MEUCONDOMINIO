import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, DelinquencyReport } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { Stat, brl, day } from '@/components/finance/common';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Inadimplência — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function DelinquencyPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('finance.manage')) redirect('/inicio');
  const r = await apiGet<DelinquencyReport>('/finance/delinquency');
  if (!r.ok) redirect('/financeiro');
  const d = r.data;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Inadimplência" subtitle={`${d.rows.length} unidade(s) · ${brl(d.totalCents)} em atraso`} back="/financeiro" />
      <p className="rounded-lg border border-ink-muted/20 bg-surface p-3 text-sm">{d.note}</p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {d.byBucket.map((b) => (
          <Stat key={b.bucket} label={`${b.bucket} dias · ${b.units} un.`} value={brl(b.totalCents)} />
        ))}
      </dl>
      <div className="overflow-auto rounded-xl border border-ink-muted/20">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Unidades com cobranças em atraso, da mais antiga para a mais recente</caption>
          <thead>
            <tr>
              <th scope="col" className="p-2">Unidade</th>
              <th scope="col" className="p-2">Responsável</th>
              <th scope="col" className="p-2">Cobranças</th>
              <th scope="col" className="p-2">Mais antiga</th>
              <th scope="col" className="p-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((x) => (
              <tr key={x.unitId} className="border-t border-ink-muted/15">
                <td className="p-2">{x.unitLabel}</td>
                <td className="p-2">{x.payerName}</td>
                <td className="p-2">{x.charges}</td>
                <td className="p-2">{day(x.oldestDueDate)} ({x.daysOverdue} dias)</td>
                <td className="p-2 text-right tabular-nums">{brl(x.totalCents)}</td>
              </tr>
            ))}
            {d.rows.length === 0 && (
              <tr>
                <td colSpan={5} className="p-4 text-ink-muted">Nenhuma cobrança em atraso.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
