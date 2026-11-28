import { describe, expect, it } from 'vitest';
import { acceptInvitationRequestSchema, loginRequestSchema } from './auth.js';
import { requiresMfa } from './domain.js';

describe('schemas M01', () => {
  it('login aceita e-mail ou CPF válido', () => {
    expect(loginRequestSchema.safeParse({ identifier: 'sindico@exemplo.com', password: 'x' }).success).toBe(true);
    expect(loginRequestSchema.safeParse({ identifier: '529.982.247-25', password: 'x' }).success).toBe(true);
    expect(loginRequestSchema.safeParse({ identifier: '123', password: 'x' }).success).toBe(false);
  });

  it('convite exige senhas iguais e aceite de termos', () => {
    const base = {
      token: 'x'.repeat(32),
      displayName: 'Maria',
      password: 'senhaforte123',
      passwordConfirm: 'senhaforte123',
      acceptTerms: true,
      acceptPrivacy: true,
      termsVersion: '1.0.0',
      privacyVersion: '1.0.0',
    };
    expect(acceptInvitationRequestSchema.safeParse(base).success).toBe(true);
    expect(acceptInvitationRequestSchema.safeParse({ ...base, passwordConfirm: 'outra123456' }).success).toBe(false);
    expect(acceptInvitationRequestSchema.safeParse({ ...base, acceptTerms: false }).success).toBe(false);
  });

  it('MFA obrigatório para síndico e superadmin, opcional para morador', () => {
    expect(requiresMfa(['syndic'])).toBe(true);
    expect(requiresMfa(['platform_admin'])).toBe(true);
    expect(requiresMfa(['tenant_resident'])).toBe(false);
  });
});

describe('login em duas etapas (E1.1)', () => {
  it('login_hint normaliza e-mail e CPF', async () => {
    const { toLoginHint, loginStartSchema } = await import('./auth.js');
    expect(toLoginHint('  Sindica@Exemplo.COM ')).toBe('sindica@exemplo.com');
    expect(toLoginHint('529.982.247-25')).toBe('52998224725');
    expect(loginStartSchema.safeParse({ identifier: '529.982.247-25' }).success).toBe(true);
    expect(loginStartSchema.safeParse({ identifier: 'abc' }).success).toBe(false);
  });
});
