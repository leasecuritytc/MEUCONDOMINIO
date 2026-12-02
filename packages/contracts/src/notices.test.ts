import { describe, expect, it } from 'vitest';
import { noticeUpdateSchema, checkExpiry, checkSchedule, excerptOf, isLive, noticeInputSchema, urgentConfirmed } from './notices.js';

const base = {
  title: 'Manutenção da caixa d’água',
  bodyMarkdown: 'Haverá interrupção do fornecimento no sábado, das 8h às 12h.',
  category: 'maintenance',
  audience: [{ kind: 'all' }],
};

describe('aviso: validação', () => {
  it('aceita o mínimo e aplica padrões', () => {
    const r = noticeInputSchema.parse(base);
    expect(r.priority).toBe('normal');
    expect(r.channels).toEqual(['in_app']);
    expect(r.requiresAck).toBe(false);
  });
  it('rejeita título curto, HTML bruto e público vazio', () => {
    expect(noticeInputSchema.safeParse({ ...base, title: 'Oi' }).success).toBe(false);
    expect(noticeInputSchema.safeParse({ ...base, bodyMarkdown: 'Texto <script>alert(1)</script> aqui' }).success).toBe(false);
    expect(noticeInputSchema.safeParse({ ...base, audience: [] }).success).toBe(false);
  });
  it('público por unidades e estruturas exige ids', () => {
    expect(noticeInputSchema.safeParse({ ...base, audience: [{ kind: 'units', unitIds: [] }] }).success).toBe(false);
    expect(noticeInputSchema.safeParse({ ...base, audience: [{ kind: 'structures', structureIds: ['9b0a7b0e-6f4e-4b53-8c5e-5f1f3f1f3f1f'] }] }).success).toBe(true);
  });
  it('o mural é obrigatório e os demais canais são aceitos (fase 2)', () => {
    expect(noticeInputSchema.safeParse({ ...base, channels: ['in_app', 'whatsapp', 'email', 'push', 'sms'] }).success).toBe(true);
    expect(noticeInputSchema.safeParse({ ...base, channels: ['whatsapp'] }).success).toBe(false);
    expect(noticeInputSchema.safeParse({ ...base, channels: ['in_app', 'telegram'] }).success).toBe(false);
  });
});

describe('atualização parcial', () => {
  it('não injeta padrões: só o que veio muda', () => {
    expect(noticeUpdateSchema.parse({ title: 'Novo título aqui' })).toEqual({ title: 'Novo título aqui' });
    expect(noticeUpdateSchema.safeParse({}).success).toBe(false);
  });
});

describe('agendamento, expiração e urgência', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  it('agenda com ao menos 5 minutos', () => {
    expect(checkSchedule(new Date('2026-12-01T12:04:00Z'), now)).not.toBeNull();
    expect(checkSchedule(new Date('2026-12-01T12:06:00Z'), now)).toBeNull();
  });
  it('expiração no futuro e depois do início', () => {
    expect(checkExpiry(new Date('2026-11-30T00:00:00Z'), null, now)).not.toBeNull();
    expect(checkExpiry(new Date('2026-12-02T00:00:00Z'), new Date('2026-12-03T00:00:00Z'), now)).not.toBeNull();
    expect(checkExpiry(new Date('2026-12-05T00:00:00Z'), new Date('2026-12-03T00:00:00Z'), now)).toBeNull();
    expect(checkExpiry(null, null, now)).toBeNull();
  });
  it('urgente pede a palavra de confirmação', () => {
    expect(urgentConfirmed('urgent', undefined)).toBe(false);
    expect(urgentConfirmed('urgent', ' urgente ')).toBe(true);
    expect(urgentConfirmed('normal', undefined)).toBe(true);
  });
  it('publicado e não expirado aparece no mural', () => {
    const now2 = new Date('2026-12-01T12:00:00Z');
    expect(isLive({ status: 'published', expiresAt: null }, now2)).toBe(true);
    expect(isLive({ status: 'published', expiresAt: '2026-11-01T00:00:00Z' }, now2)).toBe(false);
    expect(isLive({ status: 'draft', expiresAt: null }, now2)).toBe(false);
  });
});

describe('trecho do mural', () => {
  it('tira marcações e corta com reticências', () => {
    expect(excerptOf('# Título\n\n**Atenção:** veja [o link](https://x.com)')).toBe('Título Atenção: veja o link');
    expect(excerptOf('a'.repeat(300), 50)).toHaveLength(50);
  });
});
