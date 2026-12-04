import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CATALOG_KIND_LABELS, type CurrentTenantResponse, type InvoiceView, type SubscriptionView, formatDateBR } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { AcceptButton } from '@/components/billing/forms';
import { InvBadge, SubBadge, Stat, bp, brl, day } from '@/components/billing/common';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Minha assinatura — Meu Condomínio' };
export const dynamic = 'force-dynamic';

const GUIDE: Record<string, string> = {
  trial: 'Você está no período de testes.',
  active: 'Tudo certo com a assinatura.',
  past_due: 'Há fatura vencida. Regularize para evitar restrições.',
  restricted: 'Gestão em modo leitura e sem novas competências até regularizar a fatura.',
  suspended: 'Acesso apenas para regularizar e exportar dados.',
  cancelled: 'Assinatura cancelada.',
};

export default async function SubscriptionPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/assinatura');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('subscription.read')) redirect('/inicio');
  const canAccept = me.data.permissions.includes('subscription.accept');
  const [sub, inv] = await Promise.all([apiGet<SubscriptionView | null>('/subscription'), apiGet<InvoiceView[]>('/subscription/invoices')]);
  const s = sub.ok ? sub.data : null;
  const invoices = inv.ok ? inv.data : [];
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Minha assinatura" subtitle={me.data.tenant?.legalName} />
      {!s ? (
        <p className="text-sm text-ink-muted">A SECURITY3C ainda não registrou o contrato deste condomínio.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <SubBadge status={s.status} />
            <p className="text-sm">{GUIDE[s.status]}</p>
          </div>
          <p className="rounded-lg bg-accent/10 p-3 text-sm">Acesso físico, portaria, abertura de portas e avisos urgentes nunca são bloqueados por pendência da assinatura.</p>
          {s.graceUntil && <p className="text-sm">Carência concedida até {day(s.graceUntil)}: {s.graceReason}</p>}
          {s.trialEndsOn && s.status === 'trial' && <p className="text-sm">O teste termina em {day(s.trialEndsOn)}.</p>}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Unidades contratadas" value={s.contract?.unitsContracted ?? 0} />
            <Stat label="Unidades ativas" value={s.activeUnits} />
            <Stat label="Dias em atraso" value={s.daysOverdue} />
            <Stat label="Desconto" value={bp(s.contract?.discountBp ?? 0)} />
          </dl>
          {s.unitsAlert && <p role="alert" className="text-sm text-danger"><span aria-hidden="true">⚠ </span>Há mais unidades ativas do que as contratadas. O comercial da SECURITY3C vai entrar em contato para ajustar o contrato.</p>}
          {s.contract && (
            <section aria-labelledby="contr" className="rounded-xl border border-ink-muted/20 bg-surface p-4">
              <h2 id="contr" className="text-lg font-semibold">Contrato, versão {s.contract.version}</h2>
              <ul className="mt-1 text-sm">
                {s.contract.items.map((i) => (
                  <li key={i.code}>{i.name} ({CATALOG_KIND_LABELS[i.kind]})</li>
                ))}
              </ul>
              <p className="mt-1 text-sm text-ink-muted">Vencimento todo dia {s.contract.billingDay}.</p>
              {s.contract.acceptedAt ? (
                <p className="mt-2 text-sm"><span aria-hidden="true">✓ </span>Aceito por {s.contract.acceptedByName} em {formatDateBR(s.contract.acceptedAt)}.</p>
              ) : canAccept ? (
                <div className="mt-3">
                  <AcceptButton />
                </div>
              ) : (
                <p className="mt-2 text-sm">Aguardando o aceite do síndico.</p>
              )}
            </section>
          )}
        </>
      )}
      <section aria-labelledby="fat">
        <h2 id="fat" className="mb-2 text-lg font-semibold">Faturas</h2>
        <ul className="space-y-2">
          {invoices.map((i) => (
            <li key={i.id} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{i.cycle} · {brl(i.totalCents)}</p>
                <InvBadge status={i.status} />
              </div>
              <p className="text-sm text-ink-muted">Vence em {day(i.dueDate)}</p>
              <ul className="mt-1 text-sm text-ink-muted">
                {i.lines.map((l, n) => (
                  <li key={n} className="flex justify-between gap-2"><span>{l.label}</span><span className="tabular-nums">{brl(l.totalCents)}</span></li>
                ))}
              </ul>
              {i.invoiceUrl && <a className="mt-1 inline-block text-sm underline" href={i.invoiceUrl} target="_blank" rel="noreferrer">Abrir boleto ou Pix</a>}
              {i.barcodeLine && <p className="mt-1 break-all text-xs tabular-nums">{i.barcodeLine}</p>}
              {i.nfseNumber && <p className="mt-1 text-sm">Nota fiscal nº {i.nfseNumber}{i.nfsePdfUrl && <> · <a className="underline" href={i.nfsePdfUrl} target="_blank" rel="noreferrer">PDF</a></>}</p>}
            </li>
          ))}
          {invoices.length === 0 && <li className="text-sm text-ink-muted">Nenhuma fatura ainda.</li>}
        </ul>
      </section>
    </main>
  );
}
