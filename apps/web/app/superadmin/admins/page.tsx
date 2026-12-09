import type { Metadata } from 'next';
import { PLATFORM_SCOPE_LABELS, SUPERADMIN_ONLY, formatDateBR, type PlatformAdminView } from '@s3c/contracts';
import { AdminRowActions, CreateAdminForm } from '@/components/platform/admins';
import { PageHeader } from '@/components/shell/page-header';
import { platformGet, requireSuperadmin } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Admins da plataforma — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

/** Admins subordinados ao superadmin único (ADR-0022). */
export default async function PlatformAdminsPage() {
  await requireSuperadmin();
  const admins = await platformGet<PlatformAdminView[]>('/platform/admins', '/superadmin/admins');
  const active = admins.filter((a) => !a.revokedAt);
  const revoked = admins.filter((a) => a.revokedAt && a.level === 'admin');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl space-y-6 px-4 py-8">
      <PageHeader title="Admins da plataforma" subtitle="Só você cria e define o acesso de cada um" back="/superadmin" />
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm">
        <p className="font-medium">Existe um único superadmin: você.</p>
        <p className="text-ink-muted">Nunca delegável: {SUPERADMIN_ONLY.join(', ')}. Admins subordinados não entram nos condomínios.</p>
      </div>
      <section aria-labelledby="ativos" className="space-y-2">
        <h2 id="ativos" className="text-lg font-semibold">Ativos</h2>
        <ul className="space-y-2">
          {active.map((a) => (
            <li key={a.userId} className="rounded-xl border border-ink-muted/20 bg-surface p-4">
              <p className="font-medium">
                {a.displayName} <span className="text-sm font-normal text-ink-muted">· {a.email}</span>
              </p>
              {a.level === 'superadmin' ? (
                <p className="text-sm text-ink-muted">Superadmin · acesso total</p>
              ) : (
                <>
                  <p className="text-sm text-ink-muted">
                    Admin subordinado desde {formatDateBR(a.grantedAt)}
                    {a.grantedByName ? `, por ${a.grantedByName}` : ''}
                  </p>
                  <p className="mt-1 text-sm">Acessos: {a.scopes.map((s) => PLATFORM_SCOPE_LABELS[s].title).join(', ') || 'nenhum'}</p>
                  <AdminRowActions userId={a.userId} scopes={a.scopes} />
                </>
              )}
            </li>
          ))}
        </ul>
      </section>
      <CreateAdminForm />
      {revoked.length > 0 && (
        <section aria-labelledby="revogados" className="space-y-2">
          <h2 id="revogados" className="text-lg font-semibold">Revogados</h2>
          <ul className="space-y-2">
            {revoked.map((a) => (
              <li key={a.userId} className="rounded-xl border border-ink-muted/20 p-4 text-sm">
                <p className="font-medium">{a.displayName} · {a.email}</p>
                <p className="text-ink-muted">
                  Revogado em {formatDateBR(a.revokedAt!)} · {a.revokeReason}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
