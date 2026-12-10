import type { Metadata } from 'next';
import Link from 'next/link';
import type { PlatformTenantListItem } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { platformGet, requireSuperadmin } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Identidade visual — Superadmin' };
export const dynamic = 'force-dynamic';

const linkClass = 'flex min-h-[44px] items-center justify-between gap-3 p-4 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent';

/** Lista dos condomínios para escolher qual identidade editar. Exclusiva do superadmin (ADR-0024). */
export default async function IdentidadePage() {
  await requireSuperadmin();
  const tenants = await platformGet<PlatformTenantListItem[]>('/platform/tenants', '/superadmin/identidade');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Identidade visual" subtitle="Logo e cores de cada condomínio. Só você edita; síndico e moradores veem o resultado." back="/superadmin" />
      {tenants.length === 0 ? (
        <p className="text-sm text-ink-muted">Nenhum condomínio cadastrado.</p>
      ) : (
        <ul className="divide-y divide-ink-muted/10 overflow-hidden rounded-xl bg-surface">
          {tenants.map((t) => (
            <li key={t.id}>
              <Link href={`/superadmin/identidade/${t.id}`} className={linkClass}>
                <span className="font-medium">{t.legalName}</span>
                <span aria-hidden="true" className="text-primary">
                  Editar →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
