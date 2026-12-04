import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, MediaListResponse } from '@s3c/contracts';
import { MediaManager } from '@/components/media/media-manager';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Fotos e vídeos — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

/** Gestão das fotos e vídeos do condomínio. Só o superadmin (white-label é da SECURITY3C). */
export default async function MidiaPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) redirect(me.status === 401 ? '/login?erro=sessao' : '/selecionar-condominio?trocar=1');
  if (!me.data.permissions.includes('media.manage')) redirect('/condominio');
  const list = await apiGet<MediaListResponse>('/media');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader
        title="Fotos e vídeos do condomínio"
        subtitle={`${me.data.tenant?.legalName ?? 'Condomínio'} · só a SECURITY3C cadastra e altera`}
        back="/condominio"
      />
      <MediaManager initial={list.ok ? list.data : { items: [], usage: null }} />
    </main>
  );
}
