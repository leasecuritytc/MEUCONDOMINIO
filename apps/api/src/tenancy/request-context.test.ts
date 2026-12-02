import { describe, expect, it } from 'vitest';
import type { Role } from '@s3c/contracts';
import { acrFromClaim, decideAccess, isFreshAuth, selectTenant, type MembershipRow } from './request-context';

const m = (tenant_id: string, roles: Role[] = ['syndic']): MembershipRow => ({
  user_id: 'u',
  tenant_id,
  tenant_name: tenant_id,
  roles,
  unit_ids: [],
  is_platform_admin: roles.includes('platform_admin'),
});

describe('selectTenant', () => {
  it('nega quando não há vínculo', () => {
    expect(selectTenant([], undefined)).toEqual({ ok: false, reason: 'NO_MEMBERSHIP' });
  });
  it('um vínculo entra direto', () => {
    expect(selectTenant([m('a')], undefined)).toMatchObject({ ok: true, membership: { tenant_id: 'a' } });
  });
  it('vários vínculos exigem escolha', () => {
    expect(selectTenant([m('a'), m('b')], undefined)).toEqual({ ok: false, reason: 'TENANT_REQUIRED' });
    expect(selectTenant([m('a'), m('b')], 'b')).toMatchObject({ ok: true, membership: { tenant_id: 'b' } });
  });
  it('nega tenant que não é do usuário', () => {
    expect(selectTenant([m('a')], 'z')).toEqual({ ok: false, reason: 'FORBIDDEN' });
  });
});

describe('decideAccess (MFA por papel e RBAC)', () => {
  it('síndico sem MFA é barrado com MFA_REQUIRED', () => {
    expect(decideAccess({ memberships: [m('a')], requestedTenantId: undefined, acr: 'aal1' })).toEqual({
      ok: false,
      status: 403,
      code: 'MFA_REQUIRED',
    });
  });
  it('síndico com MFA entra', () => {
    expect(decideAccess({ memberships: [m('a')], requestedTenantId: undefined, acr: 'aal2' }).ok).toBe(true);
  });
  it('morador entra só com senha', () => {
    expect(decideAccess({ memberships: [m('a', ['owner'])], requestedTenantId: undefined, acr: 'aal1' }).ok).toBe(true);
  });
  it('superadmin exige MFA', () => {
    const r = decideAccess({ memberships: [m('a', ['platform_admin'])], requestedTenantId: 'a', acr: 'aal1' });
    expect(r).toMatchObject({ ok: false, code: 'MFA_REQUIRED' });
  });
  it('permissão ausente no papel é negada', () => {
    const r = decideAccess({ memberships: [m('a', ['owner'])], requestedTenantId: undefined, acr: 'aal1', permission: 'finance.manage' });
    expect(r).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });
  it('auditoria só para superadmin, mesmo para síndico com MFA', () => {
    expect(decideAccess({ memberships: [m('a')], requestedTenantId: undefined, acr: 'aal2', permission: 'audit.read' })).toMatchObject({
      ok: false,
      code: 'FORBIDDEN',
    });
    expect(
      decideAccess({ memberships: [m('a', ['platform_admin'])], requestedTenantId: undefined, acr: 'aal2', permission: 'audit.read' }).ok,
    ).toBe(true);
  });
  it('MFA é conferido antes da permissão (o usuário recebe o pedido de código, não "sem permissão")', () => {
    const r = decideAccess({ memberships: [m('a')], requestedTenantId: undefined, acr: 'aal1', permission: 'audit.read' });
    expect(r).toMatchObject({ code: 'MFA_REQUIRED' });
  });
  it('acr desconhecido conta como aal1', () => {
    expect(acrFromClaim('aal2')).toBe('aal2');
    expect(acrFromClaim('1')).toBe('aal1');
    expect(acrFromClaim(undefined)).toBe('aal1');
  });
});

describe('step-up (autenticação recente)', () => {
  const now = 1_800_000_000;
  it('aceita até 5 minutos', () => {
    expect(isFreshAuth(now - 299, now)).toBe(true);
    expect(isFreshAuth(now - 301, now)).toBe(false);
  });
  it('sem auth_time ou do futuro distante não vale', () => {
    expect(isFreshAuth(undefined, now)).toBe(false);
    expect(isFreshAuth(now + 3600, now)).toBe(false);
  });
});
