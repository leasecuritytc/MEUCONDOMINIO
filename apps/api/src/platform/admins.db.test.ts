/**
 * Admins subordinados contra um PostgreSQL real, com Keycloak falso (ADR-0022).
 * Sem as URLs de banco, é ignorado (roda no CI).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import type { KeycloakAdminService } from '../identity/keycloak-admin.service';
import { PlatformAdminsService, temporaryPassword } from './admins.service';

const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const ready = Boolean(process.env.DATABASE_URL && process.env.DATABASE_PLATFORM_URL && ADMIN_URL);

describe('senha provisória', () => {
  it('tem 16 caracteres aleatórios (política do realm: mín. 10)', () => {
    const a = temporaryPassword();
    expect(a).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(temporaryPassword()).not.toBe(a);
  });
});

describe.skipIf(!ready)('admins subordinados (serviço + banco)', () => {
  let admin: pg.Client;
  let db: DbService;
  let svc: PlatformAdminsService;
  const s = Date.now().toString().slice(-7);
  const created: string[] = [];
  const killed: string[] = [];
  const kc = {
    findUserId: async () => null,
    createUserWithTemporaryPassword: async () => {
      const id = `kc-${s}-${created.length}`;
      created.push(id);
      return id;
    },
    deleteUser: async () => undefined,
    listSessions: async () => [{ id: 'sessao-1' }],
    deleteSession: async (id: string) => void killed.push(id),
  } as unknown as KeycloakAdminService;
  let superId = '';
  const actor = () => ({ userId: superId, ip: '127.0.0.1', userAgent: 'vitest', sessionId: null });

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    db = new DbService();
    svc = new PlatformAdminsService(db, new AuditService(), kc);
    superId = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Ator') RETURNING id`, [`ator-${s}`])).rows[0].id;
    await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Já tem conta')`, [`exist-${s}`]);
  });

  afterAll(async () => {
    await admin?.end();
    await db?.onModuleDestroy();
  });

  it('conta nova: cria no Keycloak com senha provisória e grava o admin com os escopos', async () => {
    const r = await svc.create(actor(), { email: `novo-${s}@x.com`, displayName: 'Admin Novo', scopes: ['billing'] });
    expect(r.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const row = await admin.query(`SELECT a.level, a.scopes, a.granted_by, u.idp_subject FROM app.platform_admins a JOIN app.users u ON u.id = a.user_id WHERE a.user_id = $1`, [r.userId]);
    expect(row.rows[0]).toEqual({ level: 'admin', scopes: ['billing'], granted_by: superId, idp_subject: created[0] });
  });

  it('a senha provisória nunca vai para a auditoria', async () => {
    const r = await admin.query(`SELECT payload_text FROM audit.audit_log WHERE payload->>'action' = 'platform.admin.grant' AND payload->'actor'->>'userId' = $1`, [superId]);
    expect(r.rowCount).toBeGreaterThan(0);
    for (const x of r.rows) expect(x.payload_text).not.toMatch(/password|senha/i);
  });

  it('conta existente: só concede, sem senha nova', async () => {
    const r = await svc.create(actor(), { email: `exist-${s}@x.com`, displayName: 'Ignorado', scopes: ['incidents', 'tenants.read'] });
    expect(r.temporaryPassword).toBeNull();
    await expect(svc.create(actor(), { email: `exist-${s}@x.com`, displayName: 'De novo', scopes: ['billing'] })).rejects.toThrow(/já é admin/);
  });

  it('muda escopos com antes/depois na auditoria e revoga encerrando as sessões', async () => {
    const id = (await admin.query(`SELECT id FROM app.users WHERE email = $1`, [`exist-${s}@x.com`])).rows[0].id;
    await svc.changeScopes(actor(), id, ['commissions']);
    expect((await admin.query(`SELECT scopes FROM app.platform_admins WHERE user_id = $1`, [id])).rows[0].scopes).toEqual(['commissions']);
    await svc.revoke(actor(), id, 'Encerrou o contrato');
    const row = (await admin.query(`SELECT revoked_at, revoked_by, revoke_reason FROM app.platform_admins WHERE user_id = $1`, [id])).rows[0];
    expect(row.revoked_at).not.toBeNull();
    expect(row).toMatchObject({ revoked_by: superId, revoke_reason: 'Encerrou o contrato' });
    expect(killed).toContain('sessao-1');
    await expect(svc.changeScopes(actor(), id, ['billing'])).rejects.toThrow(/não encontrado/);
  });

  it('admin revogado pode voltar, concedido de novo pelo superadmin', async () => {
    const r = await svc.create(actor(), { email: `exist-${s}@x.com`, displayName: 'Volta', scopes: ['billing'] });
    expect(r.temporaryPassword).toBeNull();
    expect((await admin.query(`SELECT revoked_at, scopes FROM app.platform_admins WHERE user_id = $1`, [r.userId])).rows[0]).toEqual({ revoked_at: null, scopes: ['billing'] });
  });

  it('o superadmin não muda escopo, não é revogado e não revoga a si mesmo', async () => {
    const sa = (await admin.query(`SELECT user_id FROM app.platform_admins WHERE level = 'superadmin' AND revoked_at IS NULL`)).rows[0]?.user_id;
    if (sa) {
      // "não encontrado" cobre a corrida com o teste de identidade (packages/db), que transfere o posto temporariamente.
      await expect(svc.changeScopes(actor(), sa, ['billing'])).rejects.toThrow(/superadmin|não encontrado/);
      await expect(svc.revoke(actor(), sa, 'Tentativa indevida')).rejects.toThrow(/superadmin|não encontrado/);
      await expect(svc.revoke({ ...actor(), userId: sa }, sa, 'Tentativa indevida')).rejects.toThrow(/próprio acesso/);
    }
  });
});
