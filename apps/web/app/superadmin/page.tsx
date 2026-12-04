import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { PlatformTenantListItem } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { buttonPrimary } from '@/components/ui/field';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Superadmin — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

const STATUS: Record<string, string> = {
  provisioning: 'Em cadastro',
  trial: 'Em teste',
  active: 'Ativo',
  suspended: 'Suspenso',
  cancelled: 'Cancelado',
};

const fmtCnpj = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

/** Console do superadmin: contratantes da plataforma (E1.5). */
export default async function SuperadminPage() {
  const res = await apiGet<PlatformTenantListItem[]>('/platform/tenants');
  if (!res.ok) {
    if (res.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/superadmin');
    redirect('/selecionar-condominio?trocar=1');
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl px-4 py-8">
      <PageHeader title="Contratantes" subtitle="Console do superadmin" back="/selecionar-condominio?trocar=1" />
      <div className="mb-4 flex flex-wrap justify-end gap-2">
        <Link href="/superadmin/fichas" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary">
          Fichas do imóvel
        </Link>
        <Link href="/superadmin/auditoria" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary">
          Auditoria
        </Link>
        <Link href="/superadmin/comissoes" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary">
          Comissões
        </Link>
        <Link href="/superadmin/incidentes" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary">
          Incidentes
        </Link>
        <Link href="/superadmin/billing" className="inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary">
          Receita e faturas
        </Link>
        <Link href="/superadmin/novo" className={buttonPrimary}>
          Novo contratante
        </Link>
      </div>
      {res.data.length === 0 ? (
        <p className="text-sm text-ink-muted">Nenhum contratante cadastrado.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-surface">
          <table className="w-full min-w-[560px] text-left text-sm">
            <caption className="sr-only">Contratantes cadastrados</caption>
            <thead className="border-b border-ink-muted/15 text-ink-muted">
              <tr>
                <th scope="col" className="p-3 font-medium">Nome</th>
                <th scope="col" className="p-3 font-medium">CNPJ</th>
                <th scope="col" className="p-3 font-medium">Unidades</th>
                <th scope="col" className="p-3 font-medium">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-muted/10">
              {res.data.map((t) => (
                <tr key={t.id}>
                  <td className="p-3 font-medium">{t.legalName}</td>
                  <td className="p-3 tabular-nums">{fmtCnpj(t.cnpj)}</td>
                  <td className="p-3 tabular-nums">{t.contractedUnits}</td>
                  <td className="p-3">{STATUS[t.status] ?? t.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
