import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, Permission } from '@s3c/contracts';
import { LogoutButton } from '@/components/shell/logout-button';
import { apiGet } from '@/lib/api';
import { rolesLabel } from '@/lib/labels';

export const metadata: Metadata = { title: 'Início — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

const MODULES: Array<{ title: string; description: string; permission: Permission; href?: string }> = [
  { title: 'Avisos', description: 'Mural e comunicados', permission: 'notice.read', href: '/avisos' },
  { title: 'Chamados', description: 'Ocorrências, reclamações, sugestões e solicitações', permission: 'ticket.create', href: '/chamados' },
  { title: 'Financeiro', description: 'Competências, cobranças, inadimplência e conta do Asaas', permission: 'finance.manage', href: '/financeiro' },
  { title: 'Minhas cobranças', description: 'Boletos, Pix e 2ª via', permission: 'finance.read_own', href: '/minhas-cobrancas' },
  { title: 'Cadastro', description: 'Unidades, moradores, veículos e pets', permission: 'people.read', href: '/cadastro' },
  { title: 'Minha unidade', description: 'Moradores, veículos, pets e colaboradores do seu lar', permission: 'own_unit.read', href: '/minha-unidade' },
  { title: 'Colaboradores', description: 'Equipe, funcionários das unidades e terceirizadas', permission: 'staff.read', href: '/colaboradores' },
  { title: 'Minha assinatura', description: 'Contrato, faturas da plataforma e situação da conta', permission: 'subscription.read', href: '/assinatura' },
  { title: 'Relatórios e documentação', description: 'Peça à SECURITY3C relatórios para consultoria, assembleia ou banco', permission: 'report.request', href: '/relatorios' },
  { title: 'Meus dados e privacidade', description: 'Pedidos LGPD e cópia dos seus dados', permission: 'lgpd.request', href: '/lgpd' },
  { title: 'App de campo', description: 'Sua agenda, chegada ao local e checklist, mesmo sem sinal', permission: 'maintenance.assigned', href: '/campo' },
  { title: 'Minhas ordens de serviço', description: 'As OS atribuídas a você', permission: 'maintenance.assigned', href: '/minhas-os' },
  { title: 'Manutenção', description: 'Ativos, preventivas, ordens de serviço, fornecedores e conformidade', permission: 'maintenance.manage', href: '/manutencao' },
  { title: 'Manutenções programadas', description: 'Áreas comuns em manutenção', permission: 'tenant.read', href: '/manutencoes' },
  { title: 'Auditoria', description: 'Registro imutável de ações', permission: 'audit.read' },
];

export default async function HomePage() {
  const res = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!res.ok) {
    if (res.status === 401) redirect('/login?erro=sessao');
    if (res.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/inicio');
    redirect('/selecionar-condominio?trocar=1');
  }
  const { tenant, roles, permissions } = res.data;
  const visible = MODULES.filter((m) => permissions.includes(m.permission));

  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold tracking-wide text-primary">MEUCONDOMINIO</p>
          <h1 className="text-2xl font-semibold">{tenant?.legalName ?? 'Condomínio'}</h1>
          <p className="text-sm text-ink-muted">{rolesLabel(roles)}</p>
        </div>
        <nav aria-label="Conta" className="flex flex-wrap items-center gap-1">
          {permissions.includes('invitation.create') && <NavLink href="/convites">Convites</NavLink>}
          {roles.includes('platform_admin') && <NavLink href="/superadmin">Superadmin</NavLink>}
          <NavLink href="/conta/sessoes">Sessões</NavLink>
          <Link
            href="/selecionar-condominio?trocar=1"
            className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Trocar condomínio
          </Link>
          <LogoutButton />
        </nav>
      </header>

      <section aria-labelledby="modulos">
        <h2 id="modulos" className="sr-only">
          Módulos
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {visible.map((m) => (
            <li key={m.title}>
              {m.href ? (
                <Link
                  href={m.href}
                  className="block h-full rounded-xl border border-ink-muted/20 bg-surface p-4 transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <p className="font-semibold text-primary">{m.title}</p>
                  <p className="text-sm text-ink-muted">{m.description}</p>
                </Link>
              ) : (
                <div className="h-full rounded-xl border border-ink-muted/20 bg-surface p-4">
                  <p className="font-semibold">{m.title}</p>
                  <p className="text-sm text-ink-muted">{m.description}</p>
                  <p className="mt-2 text-xs text-ink-muted">Em construção</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {children}
    </Link>
  );
}
