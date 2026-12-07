/**
 * Relatórios e dashboard contra um PostgreSQL real (ADR-0022). Sem as URLs de banco, é ignorado (roda no CI).
 * Confere: coleta isolada por condomínio, documento com hash do conteúdo, nada de dado pessoal,
 * fluxo solicitar → gerar → entregar e auditoria de cada passo.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { canonicalJSON } from '@s3c/contracts/audit';
import { AuditService } from '../audit/audit.service';
import { sha256 } from '../common/crypto';
import { DbService } from '../db/db.service';
import { ReportsService } from './reports.service';

const ADMIN_URL = process.env.DATABASE_ADMIN_URL;
const ready = Boolean(process.env.DATABASE_URL && process.env.DATABASE_PLATFORM_URL && ADMIN_URL);

describe.skipIf(!ready)('relatórios (serviço + banco)', () => {
  let admin: pg.Client;
  let db: DbService;
  let svc: ReportsService;
  const s = Date.now().toString().slice(-7);
  const ids = { tA: '', tB: '', u: '', unitA: '', reqA: '' };
  const actor = () => ({ userId: ids.u, ip: '127.0.0.1', userAgent: 'vitest', sessionId: null });
  const ctxA = () => ({ tenantId: ids.tA, userId: ids.u, roles: ['syndic' as const], unitIds: [], isPlatformAdmin: false, acr: 'aal2' as const, sessionId: null, ip: '127.0.0.1', userAgent: 'vitest' });

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    db = new DbService();
    svc = new ReportsService(db, new AuditService());
    const t = await admin.query(
      `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units) VALUES
       ('condominium','vertical','Relatório A', lpad($1, 14, '3'), 'active', 10),
       ('condominium','vertical','Relatório B', lpad($1, 14, '4'), 'active', 10) RETURNING id`,
      [s],
    );
    [ids.tA, ids.tB] = t.rows.map((r) => r.id);
    ids.u = (await admin.query(`INSERT INTO app.users (idp_subject, email, display_name) VALUES ($1, $1 || '@x.com', 'Síndica Teste') RETURNING id`, [`rep-${s}`])).rows[0].id;
    for (const tid of [ids.tA, ids.tB]) {
      const st = (await admin.query(`INSERT INTO app.structures (tenant_id, kind, name) VALUES ($1, 'tower', 'Torre 1') RETURNING id`, [tid])).rows[0].id;
      const unit = (await admin.query(`INSERT INTO app.units (tenant_id, structure_id, code, kind) VALUES ($1, $2, '101', 'apartment') RETURNING id`, [tid, st])).rows[0].id;
      if (tid === ids.tA) ids.unitA = unit;
    }
    // Só o A tem cobranças: 2 de R$ 100,00 (uma vencida) e 1 cancelada.
    const payer = (await admin.query(`INSERT INTO app.people (tenant_id, full_name) VALUES ($1, 'Pagador Teste') RETURNING id`, [ids.tA])).rows[0].id;
    await admin.query(
      `INSERT INTO app.charges (tenant_id, unit_id, payer_person_id, kind, description, amount_cents, due_date, status, external_reference) VALUES
       ($1, $2, $3, 'ordinary', 'Taxa jan', 10000, '2026-01-10', 'overdue', 'rep-' || $4 || '-1'),
       ($1, $2, $3, 'ordinary', 'Taxa fev', 10000, '2026-02-10', 'pending', 'rep-' || $4 || '-2'),
       ($1, $2, $3, 'extra', 'Cancelada', 5000, '2026-02-10', 'cancelled', 'rep-' || $4 || '-3')`,
      [ids.tA, ids.unitA, payer, s],
    );
  });

  afterAll(async () => {
    await admin?.end();
    await db?.onModuleDestroy();
  });

  it('condomínio solicita; a solicitação aparece para o superadmin', async () => {
    const r = await svc.open(ctxA(), { kind: 'consultoria', purpose: 'Documento para a consultoria anual', periodFrom: '2026-01-01', periodTo: '2026-03-31' });
    ids.reqA = r.id;
    expect(r.status).toBe('requested');
    const list = await svc.platformRequests('open');
    expect(list.find((x) => x.id === ids.reqA)).toMatchObject({ tenantName: 'Relatório A', documents: 0 });
  });

  it('não entrega sem documento gerado', async () => {
    await expect(svc.close(actor(), ids.reqA, 'delivered', 'Enviado por e-mail')).rejects.toThrow(/Gere o documento/);
  });

  it('gera documento só com os dados do próprio condomínio, sem dado pessoal e com hash do conteúdo', async () => {
    const out = await svc.generate(actor(), { tenantId: ids.tA, requestId: ids.reqA, kind: 'consultoria', periodFrom: '2026-01-01', periodTo: '2026-03-31' });
    const doc = await svc.document(actor(), out.id);
    expect(sha256(canonicalJSON(doc.content))).toBe(out.contentSha256);
    expect(doc.content.sections.map((x) => x.key)).toEqual(['cadastro', 'financeiro', 'chamados', 'manutencao', 'avisos', 'privacidade']);
    const fin = doc.content.sections.find((x) => x.key === 'financeiro')!;
    const m = Object.fromEntries(fin.metrics.map((x) => [x.key, x.value]));
    expect(m).toMatchObject({ issued: 2, issued_cents: 20000, overdue_cents: 10000, pending_cents: 10000, delinquency_bp: 5000 });
    const cad = doc.content.sections.find((x) => x.key === 'cadastro')!;
    expect(cad.metrics.find((x) => x.key === 'units')!.value).toBe(1); // não soma a unidade do B
    expect(JSON.stringify(doc.content)).not.toMatch(/Pagador Teste|@x\.com/);
    const st = await admin.query(`SELECT status FROM app.report_requests WHERE id = $1`, [ids.reqA]);
    expect(st.rows[0].status).toBe('in_progress');
  });

  it('entrega encerra a solicitação; o condomínio vê a situação, não o documento', async () => {
    await svc.close(actor(), ids.reqA, 'delivered', 'Entregue em reunião com o síndico');
    const mine = await svc.mine(ctxA());
    expect(mine.find((x) => x.id === ids.reqA)).toMatchObject({ status: 'delivered', closeNote: 'Entregue em reunião com o síndico' });
    expect(Object.keys(mine[0]!)).not.toContain('content');
  });

  it('cada passo fica na auditoria do condomínio', async () => {
    const r = await admin.query(`SELECT payload->>'action' AS a FROM audit.audit_log WHERE chain = $1 ORDER BY seq`, [`tenant:${ids.tA}`]);
    expect(r.rows.map((x) => x.a)).toEqual(['report.request', 'report.generate', 'report.view', 'report.deliver']);
  });

  it('dashboard consolida todos os condomínios', async () => {
    const d = await svc.dashboard();
    const a = d.perTenant.find((x) => x.tenantId === ids.tA)!;
    expect(a).toMatchObject({ activeUnits: 1, overdueCents: 10000, pendingReportRequests: 0 });
    expect(d.totals.overdueCents).toBeGreaterThanOrEqual(10000);
    expect(d.tenants.total).toBeGreaterThanOrEqual(2);
  });
});
