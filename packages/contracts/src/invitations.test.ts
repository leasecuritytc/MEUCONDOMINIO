import { describe, expect, it } from 'vitest';
import { canInviteRole, createInvitationRequestSchema, maskEmail } from './invitations.js';

describe('convites', () => {
  it('ninguém convida superadmin', () => {
    expect(canInviteRole(['platform_admin'], 'platform_admin')).toBe(false);
    expect(createInvitationRequestSchema.safeParse({ email: 'a@b.com', role: 'platform_admin' }).success).toBe(false);
  });

  it('síndico convida conselho e moradores, mas não revendedor', () => {
    expect(canInviteRole(['syndic'], 'council')).toBe(true);
    expect(canInviteRole(['syndic'], 'owner')).toBe(true);
    expect(canInviteRole(['syndic'], 'reseller_admin')).toBe(false);
  });

  it('subsíndico convida moradores e portaria, mas não síndico nem conselho', () => {
    expect(canInviteRole(['sub_syndic'], 'owner')).toBe(true);
    expect(canInviteRole(['sub_syndic'], 'concierge')).toBe(true);
    expect(canInviteRole(['sub_syndic'], 'syndic')).toBe(false);
    expect(canInviteRole(['sub_syndic'], 'council')).toBe(false);
  });

  it('morador não convida ninguém', () => {
    expect(canInviteRole(['owner'], 'dependent')).toBe(false);
  });

  it('e-mail é normalizado e mascarado', () => {
    expect(createInvitationRequestSchema.parse({ email: ' Ana@Exemplo.com ', role: 'owner' }).email).toBe('ana@exemplo.com');
    expect(maskEmail('ana.souza@exemplo.com')).toBe('an*******@exemplo.com');
    expect(maskEmail('a@x.com')).toBe('a***@x.com');
  });
});
