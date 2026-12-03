import { describe, expect, it } from 'vitest';
import { PLATFORM_SCOPES, canPlatform, platformAdminInputSchema, platformAdminRevokeSchema } from './platform.js';

describe('superadmin único e admins subordinados (ADR-0022)', () => {
  it('superadmin passa em tudo, inclusive nas rotas sem escopo (auditoria, relatórios, admins)', () => {
    expect(canPlatform('superadmin', [], undefined)).toBe(true);
    for (const s of PLATFORM_SCOPES) expect(canPlatform('superadmin', [], s)).toBe(true);
  });

  it('admin subordinado nunca passa em rota sem escopo (só do superadmin)', () => {
    expect(canPlatform('admin', [...PLATFORM_SCOPES], undefined)).toBe(false);
  });

  it('admin subordinado passa só nos escopos que recebeu', () => {
    expect(canPlatform('admin', ['billing'], 'billing')).toBe(true);
    expect(canPlatform('admin', ['billing'], 'commissions')).toBe(false);
    expect(canPlatform('admin', [], 'tenants.read')).toBe(false);
  });

  it('quem não é admin não passa', () => {
    expect(canPlatform(null, ['billing'], 'billing')).toBe(false);
    expect(canPlatform(undefined, [], undefined)).toBe(false);
  });

  it('criação: e-mail normalizado, escopos sem repetição e ao menos um', () => {
    const v = platformAdminInputSchema.parse({ email: '  Fulano@Empresa.com ', displayName: 'Fulano de Tal', scopes: ['billing', 'billing', 'incidents'] });
    expect(v.email).toBe('fulano@empresa.com');
    expect(v.scopes).toEqual(['billing', 'incidents']);
    expect(platformAdminInputSchema.safeParse({ email: 'a@b.com', displayName: 'Fulano', scopes: [] }).success).toBe(false);
  });

  it('auditoria e relatórios não existem como escopo delegável', () => {
    expect(platformAdminInputSchema.safeParse({ email: 'a@b.com', displayName: 'Fulano', scopes: ['audit'] }).success).toBe(false);
    expect(platformAdminInputSchema.safeParse({ email: 'a@b.com', displayName: 'Fulano', scopes: ['reports'] }).success).toBe(false);
  });

  it('revogação exige motivo', () => {
    expect(platformAdminRevokeSchema.safeParse({ reason: 'ok' }).success).toBe(false);
    expect(platformAdminRevokeSchema.safeParse({ reason: 'Saiu da empresa' }).success).toBe(true);
  });
});
