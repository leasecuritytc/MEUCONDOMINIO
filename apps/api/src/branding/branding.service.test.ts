/**
 * Identidade visual contra o banco de verdade (pula sem DATABASE_URL): padrão SECURITY3C, gravação com
 * logo conferido pelos bytes, versão otimista, restauração com motivo, auditoria e leitura pelo condomínio.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { BRANDING_DEFAULT } from '@s3c/contracts';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import type { RequestContext } from '../tenancy/request-context';
import { BrandingService } from './branding.service';

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const PLATFORM_URL = process.env.DATABASE_PLATFORM_URL;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const colors = { primaryColor: '#1D4ED8', secondaryColor: '#0F172A', accentColor: '#B45309' };

describe.skipIf(!APP_URL || !ADMIN_URL || !PLATFORM_URL)('BrandingService', () => {
  let admin: pg.Client;
  let svc: BrandingService;
  let db: DbService;
  let ctx: RequestContext;
  let tenantId: string;
  let actor: { userId: string; ip: string; userAgent: string; sessionId: null };
  const s = Date.now().toString().slice(-7);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    tenantId = (
      await admin.query(
        `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES ('condominium','vertical','Residencial Azul', lpad($1, 14, '4'), 'active', 10) RETURNING id`,
        [s],
      )
    ).rows[0].id;
    const userId = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Super') RETURNING id`, [`marca-svc-${s}`])).rows[0].id;
    db = new DbService();
    svc = new BrandingService(db, new AuditService());
    actor = { userId, ip: '127.0.0.1', userAgent: 'teste', sessionId: null };
    ctx = { tenantId, userId, roles: ['owner'], unitIds: [], isPlatformAdmin: false, acr: 'aal1', sessionId: null, ip: '127.0.0.1', userAgent: 'teste' } as RequestContext;
  });

  afterAll(async () => {
    await db?.onModuleDestroy();
    await admin?.end();
  });

  it('sem cadastro, o condomínio vê a identidade padrão da SECURITY3C', async () => {
    const v = await svc.forTenant(ctx);
    expect(v).toMatchObject({ ...BRANDING_DEFAULT, isDefault: true, logoUrl: null, version: 0 });
  });

  it('grava cores e logo, audita sem os bytes e o condomínio passa a ver', async () => {
    const v = await svc.save(actor, tenantId, { ...colors, logo: { base64: PNG.toString('base64'), alt: 'Logo do Residencial Azul' }, version: 0 });
    expect(v).toMatchObject({ ...colors, logoMime: 'image/png', logoSizeBytes: PNG.length, isDefault: false, version: 1, tenantName: 'Residencial Azul' });
    const seen = await svc.forTenant(ctx);
    expect(seen).toMatchObject({ ...colors, logoUrl: '/api/identidade/logo?v=1', logoAlt: 'Logo do Residencial Azul' });
    expect((await svc.tenantLogo(ctx)).bytes.equals(PNG)).toBe(true);
    const a = await admin.query(`SELECT payload FROM audit.audit_log WHERE tenant_id = $1 AND payload->>'action' = 'branding.update'`, [tenantId]);
    expect(a.rowCount).toBe(1);
    expect(JSON.stringify(a.rows[0].payload)).not.toContain(PNG.toString('base64'));
    expect(a.rows[0].payload.diff.after.logoSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('recusa versão desatualizada e logo inseguro', async () => {
    await expect(svc.save(actor, tenantId, { ...colors, logo: 'keep', version: 0 })).rejects.toMatchObject({ status: 409 });
    const evil = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>').toString('base64');
    await expect(svc.save(actor, tenantId, { ...colors, logo: { base64: evil, alt: 'Logo' }, version: 1 })).rejects.toMatchObject({ status: 422 });
    await expect(svc.save(actor, tenantId, { ...colors, logo: { base64: Buffer.from('GIF89a1234567890').toString('base64'), alt: 'Logo' }, version: 1 })).rejects.toMatchObject({ status: 422 });
  });

  it('mantém o logo ao trocar só as cores e restaura o padrão com motivo', async () => {
    const v2 = await svc.save(actor, tenantId, { ...colors, primaryColor: '#7C2D12', logo: 'keep', logoAlt: 'Logo azul do residencial', version: 1 });
    expect(v2).toMatchObject({ primaryColor: '#7C2D12', logoMime: 'image/png', logoAlt: 'Logo azul do residencial', version: 2 });
    const r = await svc.reset(actor, tenantId, { reason: 'Pedido do síndico', version: 2 });
    expect(r).toMatchObject({ ...BRANDING_DEFAULT, isDefault: true, logoUrl: null, version: 3 });
    await expect(svc.tenantLogo(ctx)).rejects.toMatchObject({ status: 404 });
    const a = await admin.query(`SELECT payload FROM audit.audit_log WHERE tenant_id = $1 AND payload->>'action' = 'branding.reset'`, [tenantId]);
    expect(a.rows[0].payload.diff.after.reason).toBe('Pedido do síndico');
  });

  it('condomínio inexistente dá 404', async () => {
    await expect(svc.forPlatform('00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ status: 404 });
  });
});
