import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, Permission } from '@s3c/contracts';
import { LogoutButton } from '@/components/shell/logout-button';
import { apiGet } from '@/lib/api';
import { rolesLabel } from '@/lib/labels';
import { loadMedia } from '@/lib/media';
import { Brand } from '@/components/shell/brand';
import { ModuleIcon } from '@/components/shell/module-icon';
import { Hero, heroButton, heroButtonGhost } from '@/components/media/hero';
import { Gallery } from '@/components/media/gallery';

export const metadata: Metadata = { title: 'Início — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

const MODULES: Array<{ title: string; description: string; permission: Permission; href?: string; icon: string }> = [
  { title: 'Avisos', description: 'Mural e comunicados', permission: 'notice.read', href: '/avisos', icon: 'avisos' },
  { title: 'Chamados', description: 'Ocorrências, reclamações, sugestões e solicitações', permission: 'ticket.create', href: '/chamados', icon: 'chamados' },
  {
    title: 'Financeiro',
    description: 'Competências, cobranças, inadimplência e conta do Asaas',
    permission: 'finance.manage',
    href: '/financeiro',
    icon: 'financeiro',
  },
  { title: 'Minhas cobranças', description: 'Boletos, Pix e 2ª via', permission: 'finance.read_own', href: '/minhas-cobrancas', icon: 'cobrancas' },
  { title: 'Cadastro', description: 'Unidades, moradores, veículos e pets', permission: 'people.read', href: '/cadastro', icon: 'cadastro' },
  {
    title: 'Minha unidade',
    description: 'Moradores, veículos, pets e colaboradores do seu lar',
    permission: 'own_unit.read',
    href: '/minha-unidade',
    icon: 'unidade',
  },
  {
    title: 'Colaboradores',
    description: 'Equipe, funcionários das unidades e terceirizadas',
    permission: 'staff.read',
    href: '/colaboradores',
    icon: 'colaboradores',
  },
  {
    title: 'Minha assinatura',
    description: 'Contrato, faturas da plataforma e situação da conta',
    permission: 'subscription.read',
    href: '/assinatura',
    icon: 'assinatura',
  },
  {
    title: 'Relatórios e documentação',
    description: 'Peça à SECURITY3C relatórios para consultoria, assembleia ou banco',
    permission: 'report.request',
    href: '/relatorios',
    icon: 'relatorios',
  },
  { title: 'Meus dados e privacidade', description: 'Pedidos LGPD e cópia dos seus dados', permission: 'lgpd.request', href: '/lgpd', icon: 'privacidade' },
  {
    title: 'App de campo',
    description: 'Sua agenda, chegada ao local e checklist, mesmo sem sinal',
    permission: 'maintenance.assigned',
    href: '/campo',
    icon: 'campo',
  },
  { title: 'Minhas ordens de serviço', description: 'As OS atribuídas a você', permission: 'maintenance.assigned', href: '/minhas-os', icon: 'os' },
  {
    title: 'Manutenção',
    description: 'Ativos, preventivas, ordens de serviço, fornecedores e conformidade',
    permission: 'maintenance.manage',
    href: '/manutencao',
    icon: 'manutencao',
  },
  { title: 'Manutenções programadas', description: 'Áreas comuns em manutenção', permission: 'tenant.read', href: '/manutencoes', icon: 'programadas' },
  { title: 'Auditoria', description: 'Registro imutável de ações', permission: 'audit.read', icon: 'auditoria' },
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

  const media = await loadMedia();
  const isSuper = roles.includes('platform_admin');

  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-6 sm:py-8">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Brand />
        <nav aria-label="Conta" className="flex flex-wrap items-center gap-1">
          {permissions.includes('invitation.create') && <NavLink href="/convites">Convites</NavLink>}
          {isSuper && <NavLink href="/superadmin">Superadmin</NavLink>}
          {isSuper && <NavLink href="/apoio">Visão de apoio</NavLink>}
          <NavLink href="/conta/sessoes">Sessões</NavLink>
          <NavLink href="/selecionar-condominio?trocar=1">Trocar condomínio</NavLink>
          <LogoutButton />
        </nav>
      </header>

      <Hero picture={media.cover} eyebrow={greeting()} title={tenant?.legalName ?? 'Condomínio'} subtitle={rolesLabel(roles)}>
        <Link href="/condominio" className={heroButton}>
          Conheça o condomínio
        </Link>
        {permissions.includes('notice.read') && (
          <Link href="/avisos" className={heroButtonGhost}>
            Ver avisos
          </Link>
        )}
        {permissions.includes('media.manage') && (
          <Link href="/condominio/midia" className={heroButtonGhost}>
            Fotos e vídeos
          </Link>
        )}
      </Hero>

      <section aria-labelledby="modulos" className="mt-8">
        <h2 id="modulos" className="mb-3 text-lg font-semibold">
          O que você quer fazer?
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((m) => (
            <li key={m.title}>
              {m.href ? (
                <Link
                  href={m.href}
                  className="flex h-full items-start gap-3 rounded-xl border border-ink-muted/20 bg-surface p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:hover:translate-y-0"
                >
                  <ModuleIcon name={m.icon} />
                  <span>
                    <span className="block font-semibold text-primary">{m.title}</span>
                    <span className="block text-sm text-ink-muted">{m.description}</span>
                  </span>
                </Link>
              ) : (
                <div className="flex h-full items-start gap-3 rounded-xl border border-ink-muted/20 bg-surface p-4">
                  <ModuleIcon name={m.icon} />
                  <span>
                    <span className="block font-semibold">{m.title}</span>
                    <span className="block text-sm text-ink-muted">{m.description}</span>
                    <span className="mt-2 block text-xs text-ink-muted">Em construção</span>
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="areas" className="mt-10">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 id="areas" className="text-lg font-semibold">
            Áreas do condomínio
          </h2>
          <Link
            href="/condominio"
            className="flex min-h-[44px] items-center text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Ver todas as fotos e o vídeo
          </Link>
        </div>
        <Gallery pictures={media.gallery.slice(0, 6)} label="Fotos das áreas do condomínio" />
        {!media.hasRealPhotos && (
          <p className="mt-2 text-xs text-ink-muted">
            Imagens ilustrativas da SECURITY3C. As fotos reais do condomínio entram aqui assim que forem cadastradas.
          </p>
        )}
      </section>
    </main>
  );
}

/** Saudação pelo horário de Brasília. */
function greeting(): string {
  const h = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(new Date()));
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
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
