'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Labels, RegistryDashboard } from '@s3c/contracts';
import { pluralize } from '@s3c/contracts';
import { Dialog } from '@/components/ui/dialog';
import { Alert, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

interface Kpi {
  label: string;
  value: string | number;
  hint?: string;
  href?: string;
  alert?: boolean;
}

/** Painel de cadastro (E2.9): indicadores que levam à lista filtrada. */
export function RegistryDashboardView({ data, labels, hasResidents, canWrite }: { data: RegistryDashboard; labels: Labels; hasResidents: boolean; canWrite: boolean }) {
  const [d, setD] = useState(data);
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const units = pluralize(labels.unit);
  const over = d.units.contracted > 0 && d.units.total > d.units.contracted;

  const kpis: Kpi[] = [
    { label: `Total de ${units.toLowerCase()}`, value: d.units.total, hint: `Contratadas: ${d.units.contracted}`, href: '/cadastro', alert: over },
    ...(hasResidents
      ? ([
          { label: 'Ocupadas', value: d.units.occupied, hint: `Vagas ou à venda: ${d.units.vacant} · sem informação: ${d.units.unknown}` },
          { label: 'Moradores', value: d.residents.registered, hint: `Declarados: ${d.residents.declared}` },
          { label: 'Pets', value: d.pets },
        ] as Kpi[])
      : []),
    { label: 'Veículos', value: d.vehicles },
    ...(hasResidents
      ? ([
          { label: 'Sem responsável financeiro', value: d.withoutFinancialResponsible, href: '/cadastro?filtro=sem-responsavel', alert: d.withoutFinancialResponsible > 0 },
          { label: 'Cadastros desatualizados', value: d.stale, hint: 'Sem confirmação há mais de 12 meses', alert: d.stale > 0 },
        ] as Kpi[])
      : []),
    { label: 'Colaboradores ativos', value: d.staff.active, href: '/colaboradores' },
    { label: 'Documentos vencendo', value: d.staff.documentsExpiring, hint: `Vencidos: ${d.staff.documentsExpired}`, href: '/colaboradores', alert: d.staff.documentsExpiring + d.staff.documentsExpired > 0 },
  ];

  async function onCampaign() {
    setBusy(true);
    const r = await bff<{ requested: number }>('POST', 'registry/review-request');
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setConfirm(false);
    setNotice(`Recadastramento pedido a ${r.data.requested} ${r.data.requested === 1 ? labels.unit.toLowerCase() : units.toLowerCase()}.`);
    const fresh = await bff<RegistryDashboard>('GET', 'registry/dashboard');
    if (fresh.ok) setD(fresh.data);
  }

  return (
    <div className="space-y-6">
      {notice && <Alert kind="success">{notice}</Alert>}
      {over && <Alert kind="info">O total ({d.units.total}) passa do contratado ({d.units.contracted}). A diferença vira ajuste comercial, sem bloquear nada.</Alert>}

      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => {
          const body = (
            <>
              <span className="block text-sm text-ink-muted">{k.label}</span>
              <span className={`block text-3xl font-semibold ${k.alert ? 'text-warning' : ''}`}>{k.value}</span>
              {k.hint && <span className="block text-xs text-ink-muted">{k.hint}</span>}
            </>
          );
          return (
            <li key={k.label}>
              {k.href ? (
                <Link href={k.href} className="block h-full min-h-11 rounded-xl border border-ink-muted/20 bg-surface p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  {body}
                </Link>
              ) : (
                <div className="h-full rounded-xl border border-ink-muted/20 bg-surface p-4">{body}</div>
              )}
            </li>
          );
        })}
      </ul>

      {hasResidents && (
        <section aria-labelledby="recad" className="space-y-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
          <h2 id="recad" className="text-lg font-semibold">
            Recadastramento
          </h2>
          <p className="text-sm text-ink-muted">Peça ao titular de cada {labels.unit.toLowerCase()} que confirme moradores, veículos e pets.</p>
          {d.reviewDonePercent !== null && (
            <div>
              <p className="text-sm">
                <strong>{d.reviewDonePercent}%</strong> já confirmaram na última campanha · {d.reviewRequested} ainda pendentes
              </p>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={d.reviewDonePercent} aria-label="Unidades que já confirmaram" className="mt-1 h-2 overflow-hidden rounded-full bg-ink-muted/20">
                <div className="h-full bg-primary" style={{ width: `${d.reviewDonePercent}%` }} />
              </div>
            </div>
          )}
          {canWrite && (
            <button type="button" className={buttonSecondary} onClick={() => (setError(null), setConfirm(true))}>
              Solicitar recadastramento a todos
            </button>
          )}
        </section>
      )}

      <Dialog open={confirm} title="Solicitar recadastramento" onClose={() => setConfirm(false)}>
        <div className="space-y-4">
          {error && <Alert kind="error">{error}</Alert>}
          <p className="text-sm">Todos os titulares verão o pedido em “Minha unidade”. Nenhum acesso é bloqueado por causa disso.</p>
          <button type="button" className={`${buttonPrimary} w-full`} disabled={busy} onClick={onCampaign}>
            Pedir a todos
          </button>
        </div>
      </Dialog>
    </div>
  );
}
