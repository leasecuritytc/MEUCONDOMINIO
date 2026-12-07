import { describe, expect, it } from 'vitest';
import { formatBytes, maxBytesFor, MEDIA_LIMITS, mediaMetaSchema, mediaUpdateSchema, sniffMedia } from './media.js';

const pad = (bytes: number[], len = 64) => {
  const b = new Uint8Array(len);
  b.set(bytes);
  return b;
};
const str = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe('sniffMedia', () => {
  it('reconhece JPEG, PNG e WebP', () => {
    expect(sniffMedia(pad([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe('image/jpeg');
    expect(sniffMedia(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.mime).toBe('image/png');
    expect(sniffMedia(pad([...str('RIFF'), 0, 0, 0, 0, ...str('WEBP')]))?.ext).toBe('webp');
  });

  it('reconhece MP4 e WebM como vídeo', () => {
    expect(sniffMedia(pad([0, 0, 0, 0x20, ...str('ftypisom')]))).toEqual({ kind: 'video', mime: 'video/mp4', ext: 'mp4' });
    expect(sniffMedia(pad([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, ...str('B\u0082webm')]))?.mime).toBe('video/webm');
  });

  it('recusa QuickTime, Matroska sem webm, PDF, HTML/SVG e arquivo curto', () => {
    expect(sniffMedia(pad([0, 0, 0, 0x14, ...str('ftypqt  ')]))).toBeNull();
    expect(sniffMedia(pad([0x1a, 0x45, 0xdf, 0xa3, ...str('matroska')]))).toBeNull();
    expect(sniffMedia(pad(str('%PDF-1.7')))).toBeNull();
    expect(sniffMedia(pad(str('<svg xmlns="http://www.w3.org/2000/svg">')))).toBeNull();
    expect(sniffMedia(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
  });
});

describe('limites e validação', () => {
  it('vídeo aceita mais bytes que foto', () => {
    expect(maxBytesFor('photo')).toBe(MEDIA_LIMITS.photoMaxBytes);
    expect(maxBytesFor('video')).toBeGreaterThan(maxBytesFor('photo'));
  });

  it('exige texto alternativo descritivo', () => {
    expect(mediaMetaSchema.safeParse({ title: 'Piscina', altText: 'curto', area: 'pool' }).success).toBe(false);
    const ok = mediaMetaSchema.parse({ title: 'Piscina', altText: 'Piscina adulta com deck de madeira', area: 'pool' });
    expect(ok.isCover).toBe(false);
  });

  it('atualização precisa de ao menos um campo', () => {
    expect(mediaUpdateSchema.safeParse({}).success).toBe(false);
    expect(mediaUpdateSchema.safeParse({ isCover: true }).success).toBe(true);
  });

  it('formata tamanhos em português', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB');
    expect(formatBytes(1536 * 1024 * 1024)).toBe('1,5 GB');
  });
});
