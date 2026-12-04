import type { Metadata } from 'next';
import { CATALOG_KIND_LABELS, type CatalogKind } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { CatalogForm, ReasonButton } from '@/components/billing/forms';
import { brl } from '@/components/billing/common';
import { platformGet } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Catálogo — Meu Condomínio' };
export const dynamic = 'force-dynamic';

interface Item { code: string; kind: CatalogKind; name: string; unitPriceCents: number; floorCents: number; includedQty: number; overageCents: number; entitlements: string[]; retired: boolean; retireReason: string | null }

export default async function CatalogPage() {
  const items = await platformGet<Item[]>('/platform/billing/catalog', '/superadmin/billing/catalogo');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="Catálogo" subtitle="Planos, add-ons e serviços" back="/superadmin/billing" />
      <CatalogForm />
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.code} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
            <p className="font-medium">
              {i.name} <span className="text-sm text-ink-muted">({CATALOG_KIND_LABELS[i.kind]}, {i.code})</span>
              {i.retired && <span className="ml-2 rounded-full bg-ink-muted/15 px-2 py-0.5 text-xs">Encerrado</span>}
            </p>
            <p className="text-sm text-ink-muted">
              {brl(i.unitPriceCents)}
              {i.kind === 'plan' && ` por unidade, mínimo ${brl(i.floorCents)}`}
              {i.kind === 'addon_metered' && `, franquia ${i.includedQty}, excedente ${brl(i.overageCents)}`}
              {i.entitlements.length ? ` · libera: ${i.entitlements.join(', ')}` : ''}
            </p>
            {i.retired ? <p className="text-sm">Motivo: {i.retireReason}</p> : <ReasonButton path={`platform/billing/catalog/${i.code}/retire`} label="Encerrar item" />}
          </li>
        ))}
        {items.length === 0 && <li className="text-sm text-ink-muted">Nenhum item. Crie o primeiro plano.</li>}
      </ul>
    </main>
  );
}
