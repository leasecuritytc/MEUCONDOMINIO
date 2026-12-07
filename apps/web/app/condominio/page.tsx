import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { MEDIA_AREA_LABELS, type CurrentTenantResponse, type TenantProfileView } from '@s3c/contracts';
import { Hero, heroButton, heroButtonGhost } from '@/components/media/hero';
import { Gallery } from '@/components/media/gallery';
import { ILLUSTRATIVE_VIDEO } from '@/components/media/illustrative';
import { VideoPlayer } from '@/components/media/video-player';
import { LogoutButton } from '@/components/shell/logout-button';
import { apiGet } from '@/lib/api';
import { loadMedia } from '@/lib/media';

export const metadata: Metadata = { title: 'Nosso condomínio — MEUCONDOMINIO' };
export const dynamic = 'force-dynamic';

/** Página do condomínio: capa, vídeo de apresentação e galeria das áreas comuns. Todos do condomínio veem. */
export default async function CondominioPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.status === 401) redirect('/login?erro=sessao');
    redirect('/selecionar-condominio?trocar=1');
  }
  const { tenant, permissions } = me.data;
  const [media, profile] = await Promise.all([loadMedia(), apiGet<TenantProfileView>('/tenant/profile')]);
  const name = (profile.ok && profile.data.tradeName) || tenant?.legalName || 'Condomínio';
  const canManage = permissions.includes('media.manage');
  const areas = [...new Set(media.gallery.map((p) => p.area).filter(Boolean))].map((a) => MEDIA_AREA_LABELS[a!]);

  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-6 sm:py-8">
      <div className="mb-4 flex items-center justify-between">
        <Link
          href="/inicio"
          className="flex min-h-[44px] items-center text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          ← Voltar ao início
        </Link>
        <LogoutButton />
      </div>

      <Hero
        picture={media.cover}
        size="lg"
        eyebrow="Nosso condomínio"
        title={name}
        subtitle={areas.length > 0 ? `Áreas comuns: ${areas.join(', ')}.` : undefined}
      >
        <a href="#galeria" className={heroButton}>
          Ver fotos
        </a>
        <a href="#video" className={heroButtonGhost}>
          Assistir ao vídeo
        </a>
        {canManage && (
          <Link href="/condominio/midia" className={heroButtonGhost}>
            Gerenciar fotos e vídeos
          </Link>
        )}
      </Hero>

      <section id="video" aria-labelledby="video-titulo" className="mt-10 scroll-mt-6">
        <h2 id="video-titulo" className="mb-3 text-lg font-semibold">
          {media.videos.length > 1 ? 'Vídeos' : 'Vídeo'}
        </h2>
        {media.videos.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {media.videos.map((v) => (
              <VideoPlayer key={v.id} title={v.title} description={v.altText} sources={[{ src: v.url, type: v.mime }]} />
            ))}
          </div>
        ) : (
          <div className="max-w-3xl">
            <VideoPlayer {...ILLUSTRATIVE_VIDEO} />
          </div>
        )}
      </section>

      <section id="galeria" aria-labelledby="galeria-titulo" className="mt-10 scroll-mt-6">
        <h2 id="galeria-titulo" className="mb-3 text-lg font-semibold">
          Fotos das áreas comuns
        </h2>
        <Gallery pictures={media.gallery} label="Fotos do condomínio" />
        {!media.hasRealPhotos && (
          <p className="mt-3 rounded-lg bg-surface p-3 text-sm text-ink-muted">
            Estas são imagens ilustrativas da SECURITY3C.{' '}
            {canManage
              ? 'Cadastre as fotos reais em “Gerenciar fotos e vídeos”.'
              : 'As fotos reais do condomínio aparecem aqui assim que a SECURITY3C cadastrá-las.'}
          </p>
        )}
      </section>
    </main>
  );
}
