import 'server-only';
import { MEDIA_AREA_LABELS, type MediaItemView, type MediaListResponse } from '@s3c/contracts';
import { ILLUSTRATIVE_AREAS, ILLUSTRATIVE_COVER, type Picture } from '@/components/media/illustrative';
import { apiGet } from './api';

export function toPicture(m: MediaItemView): Picture {
  return { src: m.url, alt: m.altText, title: m.title || MEDIA_AREA_LABELS[m.area], area: m.area, illustrative: false };
}

/**
 * Fotos e vídeos do condomínio com reserva ilustrativa: enquanto não há foto real, a capa e a galeria
 * usam os desenhos da SECURITY3C (marcados como ilustrativos).
 */
export async function loadMedia() {
  const res = await apiGet<MediaListResponse>('/media');
  const items = res.ok ? res.data.items : [];
  const photos = items.filter((m) => m.kind === 'photo');
  const videos = items.filter((m) => m.kind === 'video');
  const coverItem = photos.find((m) => m.isCover) ?? photos[0];
  return {
    ok: res.ok,
    usage: res.ok ? res.data.usage : null,
    items,
    photos,
    videos,
    cover: coverItem ? toPicture(coverItem) : ILLUSTRATIVE_COVER,
    gallery: photos.length > 0 ? photos.map(toPicture) : ILLUSTRATIVE_AREAS,
    hasRealPhotos: photos.length > 0,
  };
}
