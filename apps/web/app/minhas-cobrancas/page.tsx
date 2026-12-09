import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CHARGE_KIND_LABELS, type CurrentTenantResponse, type MyChargeView } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { ChargeBadge, brl, day } from '@/components/finance/common';
import { CopyButton } from '@/components/finance/copy-button';
import { apiGet } from '@/lib/api';
import { EmptyState } from '@/components/ui/empty-state';

export const metadata: Metadata = { title: 'Minhas cobranças — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

/** O morador vê só as cobranças em que ele é o pagador: 2ª via do boleto, linha digitável e Pix. */
export default async function MyChargesPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('finance.read_own')) redirect('/inicio');
  const r = await apiGet<MyChargeView[]>('/finance/me/charges');
  const list = r.ok ? r.data : [];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-4 px-4 py-8">
      <PageHeader title="Minhas cobranças" subtitle={me.data.tenant?.legalName} />
      {list.length === 0 && <EmptyState art="cobrancas" title="Você não tem cobranças">Quando houver boleto ou Pix da sua unidade, ele aparece aqui com a 2ª via.</EmptyState>}
      <ul className="space-y-3">
        {list.map((c) => (
          <li key={c.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                {CHARGE_KIND_LABELS[c.kind]}
                {c.competence ? ` · ${c.competence}` : ''} · {c.unitLabel}
              </p>
              <ChargeBadge status={c.status} />
            </div>
            <p className="text-sm text-ink-muted">
              {brl(c.amountCents)} · vence {day(c.dueDate)}
            </p>
            {(c.status === 'pending' || c.status === 'overdue') && (
              <div className="mt-3 flex flex-wrap gap-2">
                {c.boletoUrl && (
                  <a href={c.boletoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                    Abrir boleto (2ª via)
                  </a>
                )}
                {c.barcodeLine && <CopyButton text={c.barcodeLine} label="Copiar linha digitável" />}
                {c.pixPayload && <CopyButton text={c.pixPayload} label="Copiar Pix copia e cola" />}
              </div>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
