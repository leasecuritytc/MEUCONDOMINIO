import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, NoticeCard } from '@s3c/contracts';
import { Mural } from '@/components/notices/mural';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Avisos — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Mural de avisos (M03, T3.1). */
export default async function NoticesPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/avisos');
    redirect('/inicio');
  }
  if (!me.data.permissions.includes('notice.read')) redirect('/inicio');
  const notices = await apiGet<NoticeCard[]>('/notices');
  const canManage = me.data.permissions.includes('notice.publish');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-8">
      <PageHeader title="Avisos" subtitle={me.data.tenant?.legalName} />
      {canManage && (
        <p className="mb-4">
          <Link href="/gestao/avisos" className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline underline-offset-2">
            Gerenciar avisos
          </Link>
        </p>
      )}
      <p className="mb-4"><Link href="/avisos/preferencias" className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline underline-offset-2">Como quero ser avisado</Link></p>
      {!notices.ok && <p role="alert" className="mb-4 text-danger">Não foi possível carregar os avisos. Tente de novo.</p>}
      <Mural notices={notices.ok ? notices.data : []} />
    </main>
  );
}
