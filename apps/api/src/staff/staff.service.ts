import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  documentState,
  staffAccessState,
  type AccessWindow,
  type ServiceCompanyInput,
  type ServiceCompanyView,
  type StaffDetail,
  type StaffDocumentInput,
  type StaffInput,
  type StaffListItem,
  type StaffScope,
  type StaffStatus,
  type StaffUpdate,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { RegistryService, mapPgError } from '../registry/registry.service';
import type { RequestContext } from '../tenancy/request-context';

/** Data de hoje no fuso de Brasília (validade e vencimentos são datas locais). */
export const todayBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const notFound = (what: string) => new NotFoundException({ code: 'NOT_FOUND', message: `${what} não encontrado(a)` });

interface StaffRow {
  id: string;
  version: number;
  person_id: string;
  full_name: string;
  scope: StaffScope;
  function: StaffListItem['function'];
  job_title: string | null;
  employment_type: StaffListItem['employmentType'];
  unit_id: string | null;
  unit_label: string | null;
  service_company_id: string | null;
  company_name: string | null;
  access_windows: AccessWindow[];
  valid_from: string;
  valid_to: string | null;
  status: StaffStatus;
  suspend_reason: string | null;
  end_reason: string | null;
}

const STAFF_SELECT = `
  SELECT s.id, s.version, s.person_id, p.full_name, s.scope, s.function, s.job_title, s.employment_type,
         s.unit_id, CASE WHEN u.id IS NULL THEN NULL ELSE concat_ws(' › ', nullif(app.structure_path(u.structure_id), ''), u.code) END AS unit_label,
         s.service_company_id, c.legal_name AS company_name, s.access_windows, s.valid_from::text, s.valid_to::text,
         s.status, s.suspend_reason, s.end_reason
  FROM app.staff_assignments s
  JOIN app.people p ON p.id = s.person_id
  LEFT JOIN app.units u ON u.id = s.unit_id
  LEFT JOIN app.service_companies c ON c.id = s.service_company_id`;

/**
 * Colaboradores (E2.7) e empresas terceirizadas (E2.8). Toda escrita é auditada na mesma transação.
 * Suspender e encerrar valem na hora; a sincronização com os equipamentos (M10) consome estes estados.
 */
@Injectable()
export class StaffService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly registry: RegistryService,
  ) {}

  private async tx<T>(ctx: RequestContext, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.withTenant(ctx, fn);
    } catch (err) {
      mapPgError(err);
    }
  }

  private log(tx: pg.PoolClient, ctx: RequestContext, action: string, type: string, id: string | null, diff?: AuditEvent['diff']) {
    return this.audit.record(tx, ctx, { action, resource: { type, id }, outcome: 'success', diff });
  }

  // ---------- Colaboradores ----------
  async list(ctx: RequestContext, q: { scope?: StaffScope; companyId?: string; unitId?: string; search?: string; includeEnded?: boolean }): Promise<StaffListItem[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<StaffRow & { doc_kind: string | null; doc_expires: string | null }>(
        `SELECT x.*, d.kind AS doc_kind, d.expires_at::text AS doc_expires FROM (${STAFF_SELECT}
           WHERE ($1::text IS NULL OR s.scope = $1) AND ($2::uuid IS NULL OR s.service_company_id = $2)
             AND ($3::text IS NULL OR p.full_name ILIKE '%' || $3 || '%' OR c.legal_name ILIKE '%' || $3 || '%')
             AND ($4 OR s.status <> 'ended') AND ($5::uuid IS NULL OR s.unit_id = $5)) x
         LEFT JOIN LATERAL (SELECT kind, expires_at FROM app.staff_documents
                            WHERE assignment_id = x.id AND ended_at IS NULL AND expires_at IS NOT NULL ORDER BY expires_at LIMIT 1) d ON true
         ORDER BY x.status = 'ended', x.full_name LIMIT 1000`,
        [q.scope ?? null, q.companyId ?? null, q.search?.trim() || null, Boolean(q.includeEnded), q.unitId ?? null],
      );
      const today = todayBR();
      return rows.map((r) => ({
        id: r.id,
        personId: r.person_id,
        fullName: r.full_name,
        scope: r.scope,
        function: r.function,
        jobTitle: r.job_title,
        employmentType: r.employment_type,
        companyName: r.company_name,
        unitLabel: r.unit_label,
        accessState: staffAccessState({ status: r.status, validFrom: r.valid_from, validTo: r.valid_to }, today),
        validTo: r.valid_to,
        nextDocument: r.doc_kind && r.doc_expires ? { kind: r.doc_kind as never, expiresAt: r.doc_expires, state: documentState(r.doc_expires, today) } : null,
      }));
    });
  }

  async detail(ctx: RequestContext, id: string): Promise<StaffDetail> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<StaffRow>(`${STAFF_SELECT} WHERE s.id = $1`, [id]);
      const r = rows[0];
      if (!r) throw notFound('Colaborador');
      const person = await tx.query('SELECT id, full_name, cpf_masked, email, phone, birth_date::text, user_id FROM app.people WHERE id = $1', [r.person_id]);
      const p = person.rows[0];
      const docs = await tx.query<{ id: string; kind: never; description: string | null; expires_at: string | null; created_at: Date }>(
        'SELECT id, kind, description, expires_at::text, created_at FROM app.staff_documents WHERE assignment_id = $1 AND ended_at IS NULL ORDER BY expires_at NULLS LAST, created_at',
        [id],
      );
      const today = todayBR();
      return {
        id: r.id,
        version: r.version,
        person: { id: p.id, fullName: p.full_name, cpfMasked: p.cpf_masked, email: p.email, phone: p.phone, birthDate: p.birth_date, hasLogin: Boolean(p.user_id) },
        scope: r.scope,
        function: r.function,
        jobTitle: r.job_title,
        unitId: r.unit_id,
        unitLabel: r.unit_label,
        serviceCompanyId: r.service_company_id,
        companyName: r.company_name,
        employmentType: r.employment_type,
        accessWindows: r.access_windows,
        validFrom: r.valid_from,
        validTo: r.valid_to,
        status: r.status,
        accessState: staffAccessState({ status: r.status, validFrom: r.valid_from, validTo: r.valid_to }, today),
        suspendReason: r.suspend_reason,
        endReason: r.end_reason,
        documents: docs.rows.map((d) => ({
          id: d.id,
          kind: d.kind,
          description: d.description,
          expiresAt: d.expires_at,
          state: documentState(d.expires_at, today),
          createdAt: d.created_at.toISOString(),
        })),
      };
    });
  }

  private async assertCompany(tx: pg.PoolClient, companyId: string | null) {
    if (!companyId) return;
    const r = await tx.query('SELECT 1 FROM app.service_companies WHERE id = $1 AND ended_at IS NULL', [companyId]);
    if (!r.rowCount) throw new BadRequestException({ code: 'VALIDATION', message: 'Empresa terceirizada inexistente ou encerrada', fields: { serviceCompanyId: 'Escolha uma empresa ativa' } });
  }

  async create(ctx: RequestContext, b: StaffInput): Promise<{ id: string; personId: string }> {
    return this.tx(ctx, async (tx) => {
      await this.assertCompany(tx, b.serviceCompanyId);
      if (b.unitId) {
        const u = await tx.query('SELECT 1 FROM app.units WHERE id = $1 AND ended_at IS NULL', [b.unitId]);
        if (!u.rowCount) throw notFound('Unidade');
      }
      if (b.personId) {
        const p = await tx.query('SELECT 1 FROM app.people WHERE id = $1 AND ended_at IS NULL', [b.personId]);
        if (!p.rowCount) throw notFound('Pessoa');
      }
      const personId = b.personId ?? (await this.registry.insertPerson(tx, ctx, b.person!));
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.staff_assignments (tenant_id, person_id, scope, function, job_title, unit_id, service_company_id, employment_type,
                                            access_windows, valid_from, valid_to, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
        [ctx.tenantId, personId, b.scope, b.function, b.jobTitle ?? null, b.unitId, b.serviceCompanyId, b.employmentType, JSON.stringify(b.accessWindows), b.validFrom, b.validTo ?? null, ctx.userId],
      );
      const { person: _p, ...rest } = b;
      await this.log(tx, ctx, 'staff.create', 'staff_assignment', rows[0]!.id, { after: { ...rest, personId } });
      return { id: rows[0]!.id, personId };
    });
  }

  async update(ctx: RequestContext, id: string, b: StaffUpdate): Promise<{ version: number }> {
    return this.tx(ctx, async (tx) => {
      const before = await tx.query(
        `SELECT version, function, job_title, service_company_id, employment_type, access_windows, valid_from::text, valid_to::text, status
         FROM app.staff_assignments WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const r = before.rows[0];
      if (!r) throw notFound('Colaborador');
      if (r.status === 'ended') throw new ConflictException({ code: 'CONFLICT', message: 'Vínculo encerrado não pode ser editado' });
      if (r.version !== b.version) throw new ConflictException({ code: 'CONFLICT', message: 'Outra pessoa alterou este cadastro. Recarregue a página e tente de novo.' });
      await this.assertCompany(tx, b.serviceCompanyId);
      const { rows } = await tx.query<{ version: number }>(
        `UPDATE app.staff_assignments SET function = $2, job_title = $3, service_company_id = $4, employment_type = $5, access_windows = $6,
                valid_from = $7, valid_to = $8, version = version + 1 WHERE id = $1 RETURNING version`,
        [id, b.function, b.jobTitle ?? null, b.serviceCompanyId, b.employmentType, JSON.stringify(b.accessWindows), b.validFrom, b.validTo ?? null],
      );
      const { version: _v, ...after } = b;
      const { version: _bv, ...prev } = r;
      await this.log(tx, ctx, 'staff.update', 'staff_assignment', id, { before: prev, after });
      return rows[0]!;
    });
  }

  /** Suspender (efeito imediato), reativar ou encerrar. */
  async setStatus(ctx: RequestContext, id: string, action: 'suspend' | 'reactivate' | 'end', reason?: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const cur = await tx.query<{ status: StaffStatus }>('SELECT status FROM app.staff_assignments WHERE id = $1 FOR UPDATE', [id]);
      const st = cur.rows[0]?.status;
      if (!st) throw notFound('Colaborador');
      if (st === 'ended') throw new ConflictException({ code: 'CONFLICT', message: 'Este vínculo já foi encerrado' });
      if (action === 'suspend') {
        if (st === 'suspended') throw new ConflictException({ code: 'CONFLICT', message: 'O acesso já está suspenso' });
        await tx.query("UPDATE app.staff_assignments SET status = 'suspended', suspended_at = now(), suspend_reason = $2, version = version + 1 WHERE id = $1", [id, reason]);
      } else if (action === 'reactivate') {
        if (st !== 'suspended') throw new ConflictException({ code: 'CONFLICT', message: 'O acesso não está suspenso' });
        await tx.query("UPDATE app.staff_assignments SET status = 'active', suspended_at = NULL, suspend_reason = NULL, version = version + 1 WHERE id = $1", [id]);
      } else {
        await tx.query(
          "UPDATE app.staff_assignments SET status = 'ended', ended_at = now(), end_reason = $2, suspended_at = NULL, version = version + 1 WHERE id = $1",
          [id, reason],
        );
      }
      await this.log(tx, ctx, `staff.${action}`, 'staff_assignment', id, { before: { status: st }, after: { reason: reason ?? null } });
    });
  }

  /** O vínculo é de colaborador da unidade informada? (usado pelo titular em "Minha unidade") */
  async assertUnitStaff(ctx: RequestContext, unitId: string, staffId: string): Promise<void> {
    const r = await this.tx(ctx, (tx) => tx.query("SELECT 1 FROM app.staff_assignments WHERE id = $1 AND unit_id = $2 AND scope = 'unit_staff'", [staffId, unitId]));
    if (!r.rowCount) throw notFound('Colaborador');
  }

  // ---------- Documentos ----------
  async addDocument(ctx: RequestContext, assignmentId: string, b: StaffDocumentInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      const a = await tx.query("SELECT 1 FROM app.staff_assignments WHERE id = $1 AND status <> 'ended'", [assignmentId]);
      if (!a.rowCount) throw notFound('Colaborador');
      const { rows } = await tx.query<{ id: string }>(
        'INSERT INTO app.staff_documents (tenant_id, assignment_id, kind, description, expires_at, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [ctx.tenantId, assignmentId, b.kind, b.description ?? null, b.expiresAt ?? null, ctx.userId],
      );
      await this.log(tx, ctx, 'staff.document.create', 'staff_document', rows[0]!.id, { after: { assignmentId, ...b } });
      return rows[0]!;
    });
  }

  async endDocument(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await tx.query('UPDATE app.staff_documents SET ended_at = now(), end_reason = $2 WHERE id = $1 AND ended_at IS NULL', [id, reason]);
      if (!r.rowCount) throw notFound('Documento');
      await this.log(tx, ctx, 'staff.document.end', 'staff_document', id, { after: { reason } });
    });
  }

  // ---------- Empresas terceirizadas ----------
  async companies(ctx: RequestContext, includeEnded: boolean): Promise<ServiceCompanyView[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query(
        `SELECT c.id, c.legal_name, c.cnpj, c.service_type, c.contract_start::text, c.contract_end::text, c.contact_name, c.contact_phone,
                c.ended_at, c.end_reason,
                (SELECT count(*) FROM app.staff_assignments s WHERE s.service_company_id = c.id AND s.status <> 'ended') AS staff
         FROM app.service_companies c WHERE ($1 OR c.ended_at IS NULL) ORDER BY c.ended_at NULLS FIRST, c.legal_name`,
        [includeEnded],
      );
      return rows.map((c) => ({
        id: c.id,
        legalName: c.legal_name,
        cnpj: c.cnpj,
        serviceType: c.service_type,
        contractStart: c.contract_start,
        contractEnd: c.contract_end,
        contactName: c.contact_name,
        contactPhone: c.contact_phone,
        active: !c.ended_at,
        endReason: c.end_reason,
        activeStaff: Number(c.staff),
      }));
    });
  }

  async createCompany(ctx: RequestContext, b: ServiceCompanyInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.service_companies (tenant_id, legal_name, cnpj, service_type, contract_start, contract_end, contact_name, contact_phone, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [ctx.tenantId, b.legalName, b.cnpj, b.serviceType, b.contractStart, b.contractEnd ?? null, b.contactName ?? null, b.contactPhone ?? null, ctx.userId],
      );
      await this.log(tx, ctx, 'service_company.create', 'service_company', rows[0]!.id, { after: { ...b } });
      return rows[0]!;
    });
  }

  async updateCompany(ctx: RequestContext, id: string, b: ServiceCompanyInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const before = await tx.query(
        'SELECT legal_name, cnpj, service_type, contract_start::text, contract_end::text, contact_name, contact_phone FROM app.service_companies WHERE id = $1 AND ended_at IS NULL FOR UPDATE',
        [id],
      );
      if (!before.rows[0]) throw notFound('Empresa');
      await tx.query(
        `UPDATE app.service_companies SET legal_name = $2, cnpj = $3, service_type = $4, contract_start = $5, contract_end = $6, contact_name = $7, contact_phone = $8 WHERE id = $1`,
        [id, b.legalName, b.cnpj, b.serviceType, b.contractStart, b.contractEnd ?? null, b.contactName ?? null, b.contactPhone ?? null],
      );
      await this.log(tx, ctx, 'service_company.update', 'service_company', id, { before: before.rows[0], after: { ...b } });
    });
  }

  /** Encerra o contrato e, em cascata, os acessos de todos os colaboradores da empresa. */
  async endCompany(ctx: RequestContext, id: string, b: { reason: string; endsOn?: string }): Promise<{ endedStaff: number }> {
    return this.tx(ctx, async (tx) => {
      const c = await tx.query<{ legal_name: string }>('SELECT legal_name FROM app.service_companies WHERE id = $1 AND ended_at IS NULL FOR UPDATE', [id]);
      if (!c.rows[0]) throw notFound('Empresa');
      const endsOn = b.endsOn ?? todayBR();
      await tx.query(
        'UPDATE app.service_companies SET ended_at = now(), end_reason = $2, contract_end = least(coalesce(contract_end, $3::date), $3::date) WHERE id = $1',
        [id, b.reason, endsOn],
      );
      const staff = await tx.query<{ id: string; status: StaffStatus }>(
        `UPDATE app.staff_assignments s SET status = 'ended', ended_at = now(), suspended_at = NULL,
                end_reason = $2, version = version + 1
         FROM (SELECT id, status FROM app.staff_assignments WHERE service_company_id = $1 AND status <> 'ended' FOR UPDATE) old
         WHERE s.id = old.id RETURNING s.id, old.status`,
        [id, `Contrato da empresa ${c.rows[0].legal_name} encerrado: ${b.reason}`],
      );
      for (const s of staff.rows) {
        await this.log(tx, ctx, 'staff.end', 'staff_assignment', s.id, { before: { status: s.status }, after: { reason: b.reason, cascadeFrom: id } });
      }
      await this.log(tx, ctx, 'service_company.end', 'service_company', id, { after: { reason: b.reason, endsOn, endedStaff: staff.rowCount } });
      return { endedStaff: staff.rowCount ?? 0 };
    });
  }
}
