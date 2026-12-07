import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, RegistrationListItem, ResidentLinkItem, ResidentSignupSettings, StructureNode } from '@s3c/contracts';
import { NewResidentLink, RegistrationCard, RevokeLinkButton } from '@/components/residents/admin';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Link dos moradores — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

const fmt = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' });
const VIEWS = { pendentes: 'pending', aprovados: 'approved', recusados: 'rejected' } as const;

/** Cartão de cadastro, etapa 2: o síndico ou a administração gera links (geral ou por bloco) e aprova os cadastros. */
export default async function ResidentLinksPage({ searchParams }: { searchParams: { ver?: string } }) {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/cadastro/moradores');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('people.write')) redirect('/cadastro');
  const view = (Object.keys(VIEWS) as (keyof typeof VIEWS)[]).includes(searchParams.ver as keyof typeof VIEWS)
    ? (searchParams.ver as keyof typeof VIEWS)
    : 'pendentes';
  const [settings, links, regs, pendingAll, structures] = await Promise.all([
    apiGet<ResidentSignupSettings>('/residents/settings'),
    apiGet<ResidentLinkItem[]>('/residents/links'),
    apiGet<RegistrationListItem[]>(`/residents/registrations?status=${VIEWS[view]}`),
    view === 'pendentes' ? null : apiGet<RegistrationListItem[]>('/residents/registrations?status=pending'),
    apiGet<StructureNode[]>('/registry/structures'),
  ]);
  const enabled = settings.ok && settings.data.enabled;
  const list = regs.ok ? regs.data : [];
  const pendingCount = view === 'pendentes' ? list.length : pendingAll?.ok ? pendingAll.data.length : 0;
  const activeLinks = links.ok ? links.data.filter((l) => !l.endedAt && !l.expired) : [];
  const flat = (nodes: StructureNode[], prefix = ''): { id: string; name: string }[] =>
    nodes.flatMap((n) => [{ id: n.id, name: prefix + n.name }, ...flat(n.children, `${prefix}${n.name} · `)]);
  const groups = structures.ok ? flat(structures.data) : [];

  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader
        title="Link dos moradores"
        subtitle="Cartão de cadastro: cada morador informa quem mora e os veículos; você confere e aprova"
        back="/cadastro"
      />

      {!enabled ? (
        <section className="rounded-2xl border-b-4 border-gold bg-brand p-6 text-brand-ink shadow-md">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold">Cartão de cadastro</p>
          <h2 className="mt-1 text-xl font-semibold">O cadastro por link ainda não foi liberado</h2>
          <p className="mt-2 max-w-2xl text-sm text-brand-ink/85">
            A SECURITY3C libera este recurso depois de conferir a estrutura do condomínio. Quando estiver liberado, você gera aqui um link geral ou um link por
            bloco, com QR para colar no elevador ou na portaria.
          </p>
        </section>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              ['Para aprovar', pendingCount],
              ['Links ativos', activeLinks.length],
              ['Aprovados', links.ok ? links.data.reduce((a, l) => a + l.approved, 0) : 0],
            ].map(([label, n]) => (
              <div key={label as string} className="rounded-xl border-t-4 border-gold bg-surface p-4 shadow-sm">
                <p className="text-sm text-ink-muted">{label}</p>
                <p className="text-3xl font-semibold tabular-nums text-primary">{n}</p>
              </div>
            ))}
          </div>

          <NewResidentLink groups={groups} />

          <section aria-labelledby="h-cad" className="mt-8">
            <h2 id="h-cad" className="mb-3 text-lg font-semibold">
              Cadastros recebidos
            </h2>
            <nav aria-label="Filtrar cadastros" className="mb-4 flex flex-wrap gap-2">
              {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((k) => (
                <Link
                  key={k}
                  href={`/cadastro/moradores?ver=${k}`}
                  aria-current={k === view ? 'page' : undefined}
                  className={`inline-flex min-h-[44px] items-center rounded-full border-2 px-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    k === view ? 'border-primary bg-primary text-white' : 'border-ink-muted/20 bg-surface hover:border-primary/50'
                  }`}
                >
                  {k === 'pendentes' ? `Para aprovar (${pendingCount})` : k === 'aprovados' ? 'Aprovados' : 'Recusados'}
                </Link>
              ))}
            </nav>
            {list.length === 0 ? (
              <p className="rounded-xl bg-surface p-4 text-sm text-ink-muted shadow-sm">
                {view === 'pendentes'
                  ? 'Nenhum cadastro aguardando. Envie o link aos moradores pelo grupo do condomínio ou cole o QR na portaria.'
                  : 'Nada por aqui ainda.'}
              </p>
            ) : (
              <ul className="space-y-3">
                {list.map((r) => (
                  <li key={r.id}>
                    <RegistrationCard reg={r} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="h-links" className="mt-10">
            <h2 id="h-links" className="mb-3 text-lg font-semibold">
              Links gerados
            </h2>
            {!links.ok || links.data.length === 0 ? (
              <p className="text-sm text-ink-muted">Nenhum link ainda.</p>
            ) : (
              <ul className="space-y-2">
                {links.data.map((l) => {
                  const state = l.endedAt ? 'Revogado' : l.expired ? 'Vencido' : 'Ativo';
                  return (
                    <li key={l.id} className="flex flex-col gap-2 rounded-xl bg-surface p-4 shadow-sm sm:flex-row sm:items-center">
                      <div className="flex-1">
                        <p className="font-semibold">
                          {l.label}
                          {l.structureName ? <span className="font-normal text-ink-muted"> · {l.structureName}</span> : null}
                        </p>
                        <p className="text-sm text-ink-muted">
                          Criado em {fmt(l.createdAt)} · vale até {fmt(l.expiresAt)} · {l.pending} para aprovar · {l.approved} aprovados
                        </p>
                      </div>
                      <span
                        className={`self-start rounded-full px-3 py-1 text-xs font-semibold sm:self-center ${state === 'Ativo' ? 'bg-success/15 text-success' : 'bg-ink-muted/15 text-ink-muted'}`}
                      >
                        {state}
                      </span>
                      {state === 'Ativo' && <RevokeLinkButton id={l.id} label={l.label} />}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-3 text-xs text-ink-muted">Por segurança o endereço do link só aparece quando é gerado. Se perder, revogue e gere outro.</p>
          </section>
        </>
      )}
    </main>
  );
}
