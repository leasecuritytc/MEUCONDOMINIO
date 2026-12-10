import type { Metadata } from 'next';
import Link from 'next/link';
import { canPlatform, type PlatformScope, type PlatformTenantListItem } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { buttonPrimary } from '@/components/ui/field';
import { platformGet, platformMe } from '@/lib/platform-guard';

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
const linkClass = 'inline-flex min-h-[44px] items-center rounded-lg border border-ink-muted/30 px-4 text-sm font-medium hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

/** Áreas do console. Sem escopo = exclusiva do superadmin único (ADR-0022). */
const AREAS: Array<{ href: string; label: string; scope?: PlatformScope }> = [
  { href: '/superadmin/dashboard', label: 'Dashboard' },
  { href: '/superadmin/relatorios', label: 'Relatórios e documentação' },
  { href: '/superadmin/auditoria', label: 'Auditoria' },
  { href: '/superadmin/admins', label: 'Admins da plataforma' },
  { href: '/superadmin/fichas', label: 'Fichas do imóvel' },
  { href: '/superadmin/identidade', label: 'Identidade visual' },
  { href: '/superadmin/billing', label: 'Receita e faturas', scope: 'billing' },
  { href: '/superadmin/comissoes', label: 'Comissões', scope: 'commissions' },
  { href: '/superadmin/incidentes', label: 'Incidentes', scope: 'incidents' },
];

/** Console da plataforma (E1.5): o superadmin vê tudo; o admin subordinado, só o que recebeu. */
export default async function SuperadminPage() {
  const me = await platformMe();
  const can = (scope?: PlatformScope) => canPlatform(me.platformLevel, me.platformScopes, scope);
  const tenants = can('tenants.read') ? await platformGet<PlatformTenantListItem[]>('/platform/tenants', '/superadmin') : null;
  const isSuper = me.platformLevel === 'superadmin';
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl px-4 py-8">
      <PageHeader
        title={isSuper ? 'Console do superadmin' : 'Console da plataforma'}
        subtitle={isSuper ? `${me.displayName} · acesso total` : `${me.displayName} · admin subordinado`}
        back="/selecionar-condominio?trocar=1"
      />
      <nav aria-label="Áreas do console" className="mb-6 flex flex-wrap gap-2">
        {AREAS.filter((a) => can(a.scope)).map((a) => (
          <Link key={a.href} href={a.href} className={linkClass}>
            {a.label}
          </Link>
        ))}
        {can('tenants.provision') && (
          <Link href="/superadmin/novo" className={buttonPrimary}>
            Novo contratante
          </Link>
        )}
      </nav>
      {tenants === null ? (
        <p className="text-sm text-ink-muted">Use os atalhos acima. Os acessos são definidos pelo superadmin.</p>
      ) : (
        <section aria-labelledby="contratantes">
          <h2 id="contratantes" className="mb-3 text-lg font-semibold">
            Contratantes
          </h2>
          {tenants.length === 0 ? (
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
                  {tenants.map((t) => (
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
        </section>
      )}
    </main>
  );
}
