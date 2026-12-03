import { describe, expect, it } from 'vitest';
import { selectTenant, type MembershipRow } from './request-context';

const m = (tenant_id: string): MembershipRow => ({ user_id: 'u', tenant_id, tenant_name: tenant_id, roles: ['syndic'], unit_ids: [] });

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
