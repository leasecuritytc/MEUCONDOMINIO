import { z } from 'zod';

/**
 * Fotos e vídeos do condomínio (página do condomínio, capa do início e galerias).
 * Quem envia, edita e arquiva é só o superadmin (white-label é da SECURITY3C, não do síndico).
 * Moradores e gestão só veem. Os arquivos ficam numa pasta do servidor (MEDIA_DIR), nunca no banco.
 */

export const MEDIA_KINDS = ['photo', 'video'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
export const MEDIA_KIND_LABELS: Record<MediaKind, string> = { photo: 'Foto', video: 'Vídeo' };

export const MEDIA_AREAS = ['facade', 'gatehouse', 'pool', 'party_hall', 'playground', 'gym', 'garden', 'garage', 'other'] as const;
export type MediaArea = (typeof MEDIA_AREAS)[number];
export const MEDIA_AREA_LABELS: Record<MediaArea, string> = {
  facade: 'Fachada',
  gatehouse: 'Portaria',
  pool: 'Piscina',
  party_hall: 'Salão de festas',
  playground: 'Playground',
  gym: 'Academia',
  garden: 'Jardim',
  garage: 'Garagem',
  other: 'Outros',
};

const MB = 1024 * 1024;
/** Limites por arquivo e por condomínio. A API confere o tamanho enquanto recebe (não confia no cabeçalho). */
export const MEDIA_LIMITS = {
  photoMaxBytes: 10 * MB,
  videoMaxBytes: 200 * MB,
  tenantQuotaBytes: 2048 * MB,
  maxPhotos: 80,
  maxVideos: 10,
} as const;

export type MediaMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4' | 'video/webm';
export const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,video/mp4,video/webm';

export interface SniffedMedia {
  kind: MediaKind;
  mime: MediaMime;
  ext: 'jpg' | 'png' | 'webp' | 'mp4' | 'webm';
}

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));
/** Marcas do contêiner MP4 aceitas. QuickTime (.mov, "qt  ") fica de fora: não toca em todos os navegadores. */
const MP4_BRANDS = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash', 'mmp4', 'MSNV', '3gp4', '3gp5']);

/**
 * Descobre o tipo real pelos primeiros bytes (no mínimo 64). O nome e o content-type enviados não valem:
 * um arquivo que não é JPEG, PNG, WebP, MP4 ou WebM é recusado.
 */
export function sniffMedia(head: Uint8Array): SniffedMedia | null {
  if (head.length < 12) return null;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: 'photo', mime: 'image/jpeg', ext: 'jpg' };
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => head[i] === v)) return { kind: 'photo', mime: 'image/png', ext: 'png' };
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') return { kind: 'photo', mime: 'image/webp', ext: 'webp' };
  if (ascii(head, 4, 4) === 'ftyp' && MP4_BRANDS.has(ascii(head, 8, 4))) return { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3 && ascii(head, 0, Math.min(head.length, 64)).includes('webm')) {
    return { kind: 'video', mime: 'video/webm', ext: 'webm' };
  }
  return null;
}

export function maxBytesFor(kind: MediaKind): number {
  return kind === 'photo' ? MEDIA_LIMITS.photoMaxBytes : MEDIA_LIMITS.videoMaxBytes;
}

/** Texto alternativo é obrigatório (WCAG 1.1.1): descreve o que a foto mostra ou o que o vídeo apresenta. */
export const mediaMetaSchema = z.object({
  title: z.string().trim().min(3, 'Dê um título com pelo menos 3 letras').max(80),
  altText: z.string().trim().min(10, 'Descreva a imagem em pelo menos 10 caracteres').max(250),
  area: z.enum(MEDIA_AREAS),
  isCover: z.boolean().default(false),
});
export type MediaMetaInput = z.infer<typeof mediaMetaSchema>;

export const mediaUpdateSchema = z
  .object({
    title: mediaMetaSchema.shape.title,
    altText: mediaMetaSchema.shape.altText,
    area: mediaMetaSchema.shape.area,
    isCover: z.boolean(),
    position: z.number().int().min(0).max(999),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nada para alterar');
export type MediaUpdateInput = z.infer<typeof mediaUpdateSchema>;

export const mediaArchiveSchema = z.object({ reason: z.string().trim().min(5, 'Informe o motivo').max(200) });

export interface MediaItemView {
  id: string;
  kind: MediaKind;
  mime: MediaMime;
  title: string;
  altText: string;
  area: MediaArea;
  sizeBytes: number;
  isCover: boolean;
  position: number;
  createdAt: string;
  /** Endereço no web (BFF), com a sessão do usuário. */
  url: string;
}

export interface MediaUsage {
  bytes: number;
  quotaBytes: number;
  photos: number;
  videos: number;
  maxPhotos: number;
  maxVideos: number;
}

export interface MediaListResponse {
  items: MediaItemView[];
  usage: MediaUsage;
}

export function mediaUrl(id: string): string {
  return `/api/midia/${id}`;
}

/** "12,4 MB" */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < MB) return `${(n / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} KB`;
  if (n < 1024 * MB) return `${(n / MB).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
  return `${(n / (1024 * MB)).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} GB`;
}
