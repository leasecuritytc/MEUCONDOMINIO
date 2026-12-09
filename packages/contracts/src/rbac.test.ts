import { describe, expect, it } from 'vitest';
import { ROLES } from './domain.js';
import { PERMISSIONS, ROLE_PERMISSIONS, can, permissionsOf } from './rbac.js';

describe('RBAC', () => {
  it('todo papel tem entrada na tabela', () => {
    for (const r of ROLES) expect(ROLE_PERMISSIONS[r]).toBeDefined();
  });

  it('auditoria é exclusiva do superadmin', () => {
    for (const r of ROLES) expect(can([r], 'audit.read')).toBe(r === 'platform_admin');
  });

  it('só síndico e administradora solicitam relatório; ninguém do condomínio gera', () => {
    for (const r of ROLES) expect(can([r], 'report.request')).toBe(['platform_admin', 'org_admin', 'syndic'].includes(r));
  });

  it('fotos e vídeos do condomínio só o superadmin gerencia (white-label)', () => {
    for (const r of ROLES) expect(can([r], 'media.manage')).toBe(r === 'platform_admin');
  });

  it('superadmin tem todas as permissões', () => {
    expect(permissionsOf(['platform_admin'])).toEqual([...PERMISSIONS]);
  });

  it('morador lê avisos e abre chamados, mas não gerencia', () => {
    expect(can(['owner'], 'notice.read')).toBe(true);
    expect(can(['owner'], 'ticket.create')).toBe(true);
    expect(can(['owner'], 'ticket.manage')).toBe(false);
    expect(can(['owner'], 'finance.manage')).toBe(false);
  });

  it('papéis se somam', () => {
    expect(can(['owner', 'council'], 'people.read')).toBe(true);
    expect(can([], 'tenant.read')).toBe(false);
  });

  it('só gestão financeira plena para síndico, administradora e superadmin', () => {
    const withFinance = ROLES.filter((r) => can([r], 'finance.manage'));
    expect(withFinance.sort()).toEqual(['org_admin', 'platform_admin', 'syndic'].sort());
  });
});

describe('OS atribuída (maintenance.assigned)', () => {
  it('prestador e porteiro executam; ninguém dessa lista gerencia manutenção', () => {
    expect(can(['service_provider'], 'maintenance.assigned')).toBe(true);
    expect(can(['concierge'], 'maintenance.assigned')).toBe(true);
    expect(can(['service_provider'], 'maintenance.manage')).toBe(false);
    expect(can(['concierge'], 'maintenance.manage')).toBe(false);
  });
  it('morador e dependente não recebem OS', () => {
    expect(can(['owner'], 'maintenance.assigned')).toBe(false);
    expect(can(['dependent'], 'maintenance.assigned')).toBe(false);
  });
});
