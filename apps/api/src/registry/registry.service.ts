import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  MAX_BULK_UNITS,
  MAX_STRUCTURE_DEPTH,
  generateUnitCodes,
  maskCPF,
  type EndRecordInput,
  type OccupancyInput,
  type OccupancyView,
  type PersonInput,
  type PersonSummary,
  type PetInput,
  type StructureInput,
  type StructureNode,
  type UnitBulkInput,
  type UnitDetail,
  type UnitInput,
  type UnitListItem,
  type VehicleInput,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { cpfHash } from '../common/crypto';
import { encryptPII } from '../common/pii';
import { DbService } from '../db/db.service';
import type { RequestContext } from '../tenancy/request-context';

/** Mensagens para violações de unicidade, por nome da restrição. */
const UNIQUE_MESSAGES: Record<string, string> = {
  structures_name_uq: 'Já existe um item com este nome neste nível',
  units_code_uq: 'Já existe uma unidade com esta identificação neste local',
  people_cpf_uq: 'Já existe uma pessoa com este CPF no condomínio',
  occupancies_one_payer: 'A unidade já tem um responsável financeiro',
  occupancies_active_uq: 'Esta pessoa já tem este vínculo ativo com a unidade',
  vehicles_plate_uq: 'Esta placa já está cadastrada no condomínio',
  suppliers_cnpj_uq: 'Já existe um fornecedor ativo com este CNPJ',
  suppliers_cpf_uq: 'Já existe um fornecedor ativo com este CPF',
  work_order_quotes_work_order_id_supplier_id_key: 'Este fornecedor já deu cotação para esta OS',
  work_order_quotes_selected_uq: 'Já existe uma cotação escolhida',
  work_orders_plan_due_uq: 'Já existe OS para este vencimento do plano',
  service_companies_cnpj_uq: 'Já existe uma empresa ativa com este CNPJ',
  staff_active_uq: 'Esta pessoa já tem um vínculo ativo deste tipo',
};

export function mapPgError(err: unknown): never {
  const e = err as { code?: string; constraint?: string };
  if (e.code === '23505') throw new ConflictException({ code: 'CONFLICT', message: UNIQUE_MESSAGES[e.constraint ?? ''] ?? 'Registro duplicado' });
  if (e.code === '23503') throw new NotFoundException({ code: 'NOT_FOUND', message: 'Registro relacionado não encontrado neste condomínio' });
  if (e.code === '23514') throw new BadRequestException({ code: 'VALIDATION', message: 'Dados fora das regras do cadastro' });
  throw err;
}

const today = () => new Date().toISOString().slice(0, 10);
const notFound = (what: string) => new NotFoundException({ code: 'NOT_FOUND', message: `${what} não encontrado(a)` });

@Injectable()
export class RegistryService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** Transação do condomínio + tradução de erros do banco. */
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

  // ---------- Estrutura ----------
  async structures(ctx: RequestContext): Promise<StructureNode[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{ id: string; parent_id: string | null; kind: StructureNode['kind']; name: string; sort_order: number; units: string }>(
        `SELECT s.id, s.parent_id, s.kind, s.name, s.sort_order,
                (SELECT count(*) FROM app.units u WHERE u.structure_id = s.id AND u.ended_at IS NULL) AS units
         FROM app.structures s WHERE s.ended_at IS NULL ORDER BY s.sort_order, s.name`,
      );
      const nodes = new Map<string, StructureNode>(
        rows.map((r) => [r.id, { id: r.id, parentId: r.parent_id, kind: r.kind, name: r.name, sortOrder: r.sort_order, unitCount: Number(r.units), children: [] }]),
      );
      const roots: StructureNode[] = [];
      for (const n of nodes.values()) (n.parentId && nodes.get(n.parentId) ? nodes.get(n.parentId)!.children : roots).push(n);
      return roots;
    });
  }

  async createStructure(ctx: RequestContext, b: StructureInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      let depth = 1;
      if (b.parentId) {
        const p = await tx.query<{ depth: number }>('SELECT depth FROM app.structures WHERE id = $1 AND ended_at IS NULL', [b.parentId]);
        if (!p.rows[0]) throw notFound('Estrutura');
        depth = p.rows[0].depth + 1;
        if (depth > MAX_STRUCTURE_DEPTH) throw new BadRequestException({ code: 'VALIDATION', message: `A estrutura tem no máximo ${MAX_STRUCTURE_DEPTH} níveis` });
      }
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.structures (tenant_id, parent_id, kind, name, sort_order, depth) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [ctx.tenantId, b.parentId ?? null, b.kind, b.name, b.sortOrder ?? 0, depth],
      );
      await this.log(tx, ctx, 'structure.create', 'structure', rows[0]!.id, { after: { ...b } });
      return rows[0]!;
    });
  }

  async updateStructure(ctx: RequestContext, id: string, b: Pick<StructureInput, 'name' | 'kind' | 'sortOrder'>): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const before = await tx.query('SELECT name, kind, sort_order FROM app.structures WHERE id = $1 AND ended_at IS NULL FOR UPDATE', [id]);
      if (!before.rows[0]) throw notFound('Estrutura');
      await tx.query('UPDATE app.structures SET name = $2, kind = $3, sort_order = coalesce($4, sort_order) WHERE id = $1', [id, b.name, b.kind, b.sortOrder ?? null]);
      await this.log(tx, ctx, 'structure.update', 'structure', id, { before: before.rows[0], after: { ...b } });
    });
  }

  async endStructure(ctx: RequestContext, id: string, b: EndRecordInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const busy = await tx.query<{ n: string }>(
        `SELECT (SELECT count(*) FROM app.structures WHERE parent_id = $1 AND ended_at IS NULL)
              + (SELECT count(*) FROM app.units WHERE structure_id = $1 AND ended_at IS NULL) AS n`,
        [id],
      );
      if (Number(busy.rows[0]!.n) > 0) throw new ConflictException({ code: 'CONFLICT', message: 'Encerre antes os níveis e as unidades deste item' });
      const r = await tx.query('UPDATE app.structures SET ended_at = now(), end_reason = $2 WHERE id = $1 AND ended_at IS NULL', [id, b.reason]);
      if (!r.rowCount) throw notFound('Estrutura');
      await this.log(tx, ctx, 'structure.end', 'structure', id, { after: { reason: b.reason } });
    });
  }

  // ---------- Unidades ----------
  async units(ctx: RequestContext, q: { structureId?: string; search?: string; includeEnded?: boolean }): Promise<UnitListItem[]> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        code: string;
        kind: UnitListItem['kind'];
        structure_id: string | null;
        path: string;
        floor: number | null;
        residents: string;
        vehicles: string;
        payer: string | null;
        ended_at: Date | null;
      }>(
        `SELECT u.id, u.code, u.kind, u.structure_id, app.structure_path(u.structure_id) AS path, u.floor, u.ended_at,
                (SELECT count(DISTINCT o.person_id) FROM app.occupancies o WHERE o.unit_id = u.id AND o.ends_on IS NULL AND o.is_resident) AS residents,
                (SELECT count(*) FROM app.vehicles v WHERE v.unit_id = u.id AND v.ended_at IS NULL) AS vehicles,
                (SELECT p.full_name FROM app.occupancies o JOIN app.people p ON p.id = o.person_id
                  WHERE o.unit_id = u.id AND o.is_financial_responsible AND o.ends_on IS NULL) AS payer
         FROM app.units u
         WHERE ($1::uuid IS NULL OR u.structure_id = $1)
           AND ($2::text IS NULL OR u.code ILIKE '%' || $2 || '%')
           AND ($3 OR u.ended_at IS NULL)
         ORDER BY app.structure_path(u.structure_id), u.floor NULLS FIRST, length(u.code), u.code
         LIMIT 3000`,
        [q.structureId ?? null, q.search?.trim() || null, Boolean(q.includeEnded)],
      );
      return rows.map((r) => ({
        id: r.id,
        code: r.code,
        kind: r.kind,
        structureId: r.structure_id,
        structurePath: r.path,
        floor: r.floor,
        residents: Number(r.residents),
        vehicles: Number(r.vehicles),
        financialResponsible: r.payer,
        active: !r.ended_at,
      }));
    });
  }

  private async assertStructure(tx: pg.PoolClient, structureId: string | null | undefined) {
    if (!structureId) return;
    const r = await tx.query('SELECT 1 FROM app.structures WHERE id = $1 AND ended_at IS NULL', [structureId]);
    if (!r.rowCount) throw notFound('Estrutura');
  }

  async createUnit(ctx: RequestContext, b: UnitInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      await this.assertStructure(tx, b.structureId);
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.units (tenant_id, structure_id, code, kind, floor, area_m2, ideal_fraction, parking_spots, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [ctx.tenantId, b.structureId ?? null, b.code, b.kind, b.floor ?? null, b.areaM2 ?? null, b.idealFraction ?? null, b.parkingSpots ?? 0, b.notes || null],
      );
      await this.log(tx, ctx, 'unit.create', 'unit', rows[0]!.id, { after: { ...b } });
      return rows[0]!;
    });
  }

  /** Gera unidades em lote; códigos já existentes no local são pulados (idempotente). */
  async bulkUnits(ctx: RequestContext, b: UnitBulkInput): Promise<{ created: number; skipped: string[]; activeUnits: number; contractedUnits: number }> {
    const generated = generateUnitCodes(b);
    if (generated.length === 0) throw new BadRequestException({ code: 'VALIDATION', message: 'Nenhuma unidade para gerar' });
    if (generated.length > MAX_BULK_UNITS) throw new BadRequestException({ code: 'VALIDATION', message: `Gere no máximo ${MAX_BULK_UNITS} unidades por vez` });
    return this.tx(ctx, async (tx) => {
      await this.assertStructure(tx, b.structureId);
      const { rows } = await tx.query<{ code: string }>(
        `INSERT INTO app.units (tenant_id, structure_id, code, kind, floor)
         SELECT $1, $2, g.code, $3, g.floor FROM jsonb_to_recordset($4::jsonb) AS g(code text, floor smallint)
         ON CONFLICT DO NOTHING RETURNING code`,
        [ctx.tenantId, b.structureId ?? null, b.kind, JSON.stringify(generated)],
      );
      const created = new Set(rows.map((r) => r.code));
      const skipped = generated.map((g) => g.code).filter((c) => !created.has(c));
      const counts = await tx.query<{ active: string; contracted: number }>(
        `SELECT (SELECT count(*) FROM app.units WHERE ended_at IS NULL) AS active, (SELECT contracted_units FROM app.tenants) AS contracted`,
      );
      await this.log(tx, ctx, 'unit.bulk_create', 'unit', null, { after: { ...b, created: created.size, skipped: skipped.length } });
      return { created: created.size, skipped, activeUnits: Number(counts.rows[0]!.active), contractedUnits: counts.rows[0]!.contracted };
    });
  }

  async updateUnit(ctx: RequestContext, id: string, b: UnitInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const before = await tx.query(
        'SELECT structure_id, code, kind, floor, area_m2, ideal_fraction, parking_spots, notes FROM app.units WHERE id = $1 AND ended_at IS NULL FOR UPDATE',
        [id],
      );
      if (!before.rows[0]) throw notFound('Unidade');
      await this.assertStructure(tx, b.structureId);
      await tx.query(
        `UPDATE app.units SET structure_id = $2, code = $3, kind = $4, floor = $5, area_m2 = $6, ideal_fraction = $7, parking_spots = $8, notes = $9 WHERE id = $1`,
        [id, b.structureId ?? null, b.code, b.kind, b.floor ?? null, b.areaM2 ?? null, b.idealFraction ?? null, b.parkingSpots ?? 0, b.notes || null],
      );
      await this.log(tx, ctx, 'unit.update', 'unit', id, { before: before.rows[0], after: { ...b } });
    });
  }

  async endUnit(ctx: RequestContext, id: string, b: EndRecordInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const busy = await tx.query('SELECT 1 FROM app.occupancies WHERE unit_id = $1 AND ends_on IS NULL LIMIT 1', [id]);
      if (busy.rowCount) throw new ConflictException({ code: 'CONFLICT', message: 'Encerre antes os vínculos ativos da unidade' });
      const r = await tx.query('UPDATE app.units SET ended_at = now(), end_reason = $2 WHERE id = $1 AND ended_at IS NULL', [id, b.reason]);
      if (!r.rowCount) throw notFound('Unidade');
      await tx.query("UPDATE app.vehicles SET ended_at = now(), end_reason = 'Unidade encerrada' WHERE unit_id = $1 AND ended_at IS NULL", [id]);
      await tx.query("UPDATE app.pets SET ended_at = now(), end_reason = 'Unidade encerrada' WHERE unit_id = $1 AND ended_at IS NULL", [id]);
      await this.log(tx, ctx, 'unit.end', 'unit', id, { after: { reason: b.reason } });
    });
  }

  async unit(ctx: RequestContext, id: string, includeEnded: boolean): Promise<UnitDetail> {
    return this.tx(ctx, async (tx) => {
      const u = await tx.query(
        `SELECT id, code, kind, structure_id, app.structure_path(structure_id) AS path, floor, area_m2::text, ideal_fraction::text,
                parking_spots, notes, ended_at, end_reason FROM app.units WHERE id = $1`,
        [id],
      );
      const r = u.rows[0];
      if (!r) throw notFound('Unidade');
      const occ = await tx.query(
        `SELECT o.id, o.relation, o.is_financial_responsible, o.is_resident, o.starts_on::text, o.ends_on::text, o.end_reason,
                p.id AS person_id, p.full_name, p.cpf_masked, p.email, p.phone, p.birth_date::text, p.user_id
         FROM app.occupancies o JOIN app.people p ON p.id = o.person_id
         WHERE o.unit_id = $1 AND ($2 OR o.ends_on IS NULL)
         ORDER BY o.ends_on NULLS FIRST, o.is_financial_responsible DESC, o.relation, p.full_name`,
        [id, includeEnded],
      );
      const veh = await tx.query('SELECT id, kind, plate, brand, model, color, person_id FROM app.vehicles WHERE unit_id = $1 AND ended_at IS NULL ORDER BY created_at', [id]);
      const pets = await tx.query('SELECT id, name, species, breed, size, notes FROM app.pets WHERE unit_id = $1 AND ended_at IS NULL ORDER BY name', [id]);
      return {
        id: r.id,
        code: r.code,
        kind: r.kind,
        structureId: r.structure_id,
        structurePath: r.path,
        floor: r.floor,
        areaM2: r.area_m2,
        idealFraction: r.ideal_fraction,
        parkingSpots: r.parking_spots,
        notes: r.notes,
        active: !r.ended_at,
        endReason: r.end_reason,
        occupancies: occ.rows.map(
          (o): OccupancyView => ({
            id: o.id,
            relation: o.relation,
            isFinancialResponsible: o.is_financial_responsible,
            isResident: o.is_resident,
            startsOn: o.starts_on,
            endsOn: o.ends_on,
            endReason: o.end_reason,
            person: { id: o.person_id, fullName: o.full_name, cpfMasked: o.cpf_masked, email: o.email, phone: o.phone, birthDate: o.birth_date, hasLogin: Boolean(o.user_id) },
          }),
        ),
        vehicles: veh.rows.map((v) => ({ id: v.id, kind: v.kind, plate: v.plate, brand: v.brand, model: v.model, color: v.color, personId: v.person_id })),
        pets: pets.rows.map((p) => ({ id: p.id, name: p.name, species: p.species, breed: p.breed, size: p.size, notes: p.notes })),
      };
    });
  }

  // ---------- Pessoas ----------
  async people(ctx: RequestContext, search: string | undefined): Promise<PersonSummary[]> {
    return this.tx(ctx, async (tx) => {
      const term = search?.trim() || null;
      const digits = term?.replace(/\D/g, '') ?? '';
      const { rows } = await tx.query(
        `SELECT id, full_name, cpf_masked, email, phone, birth_date::text, user_id FROM app.people
         WHERE ended_at IS NULL AND ($1::text IS NULL OR full_name ILIKE '%' || $1 || '%' OR email ILIKE '%' || $1 || '%' OR cpf_hash = $2)
         ORDER BY full_name LIMIT 50`,
        [term, digits.length === 11 ? cpfHash(digits) : null],
      );
      return rows.map((p) => ({ id: p.id, fullName: p.full_name, cpfMasked: p.cpf_masked, email: p.email, phone: p.phone, birthDate: p.birth_date, hasLogin: Boolean(p.user_id) }));
    });
  }

  private personColumns(b: PersonInput) {
    return {
      cpfEnc: b.cpf ? encryptPII(b.cpf) : null,
      cpfHash: b.cpf ? cpfHash(b.cpf) : null,
      cpfMasked: b.cpf ? maskCPF(b.cpf) : null,
    };
  }

  /** Dados da pessoa para a auditoria, sem CPF. */
  private personAudit(b: PersonInput) {
    return { fullName: b.fullName, email: b.email ?? null, phone: b.phone ?? null, birthDate: b.birthDate ?? null, hasCpf: Boolean(b.cpf) };
  }

  /** Cria pessoa com CPF cifrado e auditoria (usado também por colaboradores). */
  async insertPerson(tx: pg.PoolClient, ctx: RequestContext, b: PersonInput): Promise<string> {
    const c = this.personColumns(b);
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO app.people (tenant_id, user_id, full_name, cpf_enc, cpf_hash, cpf_masked, email, phone, birth_date, notes)
       VALUES ($1, (SELECT u.id FROM app.users u WHERE u.email = $7), $2, $3, $4, $5, $7, $6, $8, $9) RETURNING id`,
      [ctx.tenantId, b.fullName, c.cpfEnc, c.cpfHash, c.cpfMasked, b.phone ?? null, b.email ?? null, b.birthDate ?? null, b.notes ?? null],
    );
    await this.log(tx, ctx, 'person.create', 'person', rows[0]!.id, { after: this.personAudit(b) });
    return rows[0]!.id;
  }

  async createPerson(ctx: RequestContext, b: PersonInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => ({ id: await this.insertPerson(tx, ctx, b) }));
  }

  async updatePerson(ctx: RequestContext, id: string, b: PersonInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const before = await tx.query('SELECT full_name, email, phone, birth_date::text, cpf_hash IS NOT NULL AS has_cpf FROM app.people WHERE id = $1 AND ended_at IS NULL FOR UPDATE', [id]);
      if (!before.rows[0]) throw notFound('Pessoa');
      const c = this.personColumns(b);
      // CPF vazio na edição mantém o atual (a tela nunca recebe o CPF completo).
      await tx.query(
        `UPDATE app.people SET full_name = $2, email = $3, phone = $4, birth_date = $5, notes = $6,
                cpf_enc = coalesce($7, cpf_enc), cpf_hash = coalesce($8, cpf_hash), cpf_masked = coalesce($9, cpf_masked)
         WHERE id = $1`,
        [id, b.fullName, b.email ?? null, b.phone ?? null, b.birthDate ?? null, b.notes ?? null, c.cpfEnc, c.cpfHash, c.cpfMasked],
      );
      await this.log(tx, ctx, 'person.update', 'person', id, { before: before.rows[0], after: this.personAudit(b) });
    });
  }

  // ---------- Vínculos ----------
  private async assertActiveUnit(tx: pg.PoolClient, unitId: string) {
    const r = await tx.query('SELECT 1 FROM app.units WHERE id = $1 AND ended_at IS NULL', [unitId]);
    if (!r.rowCount) throw notFound('Unidade');
  }

  async addOccupancy(ctx: RequestContext, unitId: string, b: OccupancyInput): Promise<{ id: string; personId: string }> {
    return this.tx(ctx, async (tx) => {
      await this.assertActiveUnit(tx, unitId);
      const personId = b.personId ?? (await this.insertPerson(tx, ctx, b.person!));
      if (b.isFinancialResponsible) {
        await tx.query('UPDATE app.occupancies SET is_financial_responsible = false WHERE unit_id = $1 AND is_financial_responsible AND ends_on IS NULL', [unitId]);
      }
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.occupancies (tenant_id, unit_id, person_id, relation, is_financial_responsible, is_resident, starts_on)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [ctx.tenantId, unitId, personId, b.relation, b.isFinancialResponsible, b.relation === 'employee' ? false : b.isResident, b.startsOn ?? today()],
      );
      await this.log(tx, ctx, 'occupancy.create', 'occupancy', rows[0]!.id, {
        after: { unitId, personId, relation: b.relation, isFinancialResponsible: b.isFinancialResponsible, isResident: b.isResident, startsOn: b.startsOn ?? today() },
      });
      return { id: rows[0]!.id, personId };
    });
  }

  async endOccupancy(ctx: RequestContext, id: string, b: EndRecordInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await tx.query<{ unit_id: string }>(
        `UPDATE app.occupancies SET ends_on = $2, end_reason = $3, is_financial_responsible = false
         WHERE id = $1 AND ends_on IS NULL RETURNING unit_id`,
        [id, b.endsOn ?? today(), b.reason],
      );
      if (!r.rowCount) throw notFound('Vínculo');
      await this.log(tx, ctx, 'occupancy.end', 'occupancy', id, { after: { endsOn: b.endsOn ?? today(), reason: b.reason } });
    });
  }

  async setFinancialResponsible(ctx: RequestContext, id: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const o = await tx.query<{ unit_id: string }>('SELECT unit_id FROM app.occupancies WHERE id = $1 AND ends_on IS NULL FOR UPDATE', [id]);
      if (!o.rows[0]) throw notFound('Vínculo');
      const prev = await tx.query<{ id: string }>(
        'UPDATE app.occupancies SET is_financial_responsible = false WHERE unit_id = $1 AND is_financial_responsible AND ends_on IS NULL RETURNING id',
        [o.rows[0].unit_id],
      );
      await tx.query('UPDATE app.occupancies SET is_financial_responsible = true WHERE id = $1', [id]);
      await this.log(tx, ctx, 'occupancy.set_financial_responsible', 'occupancy', id, { before: { occupancyId: prev.rows[0]?.id ?? null }, after: { occupancyId: id } });
    });
  }

  // ---------- Veículos ----------
  async addVehicle(ctx: RequestContext, unitId: string, b: VehicleInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      await this.assertActiveUnit(tx, unitId);
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.vehicles (tenant_id, unit_id, person_id, kind, plate, brand, model, color) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [ctx.tenantId, unitId, b.personId ?? null, b.kind, b.plate ?? null, b.brand ?? null, b.model ?? null, b.color ?? null],
      );
      await this.log(tx, ctx, 'vehicle.create', 'vehicle', rows[0]!.id, { after: { unitId, ...b } });
      return rows[0]!;
    });
  }

  async updateVehicle(ctx: RequestContext, id: string, b: VehicleInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const before = await tx.query('SELECT kind, plate, brand, model, color, person_id FROM app.vehicles WHERE id = $1 AND ended_at IS NULL FOR UPDATE', [id]);
      if (!before.rows[0]) throw notFound('Veículo');
      await tx.query('UPDATE app.vehicles SET kind = $2, plate = $3, brand = $4, model = $5, color = $6, person_id = $7 WHERE id = $1', [
        id,
        b.kind,
        b.plate ?? null,
        b.brand ?? null,
        b.model ?? null,
        b.color ?? null,
        b.personId ?? null,
      ]);
      await this.log(tx, ctx, 'vehicle.update', 'vehicle', id, { before: before.rows[0], after: { ...b } });
    });
  }

  // ---------- Pets ----------
  async addPet(ctx: RequestContext, unitId: string, b: PetInput): Promise<{ id: string }> {
    return this.tx(ctx, async (tx) => {
      await this.assertActiveUnit(tx, unitId);
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO app.pets (tenant_id, unit_id, name, species, breed, size, notes) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [ctx.tenantId, unitId, b.name, b.species, b.breed ?? null, b.size ?? null, b.notes ?? null],
      );
      await this.log(tx, ctx, 'pet.create', 'pet', rows[0]!.id, { after: { unitId, ...b } });
      return rows[0]!;
    });
  }

  async updatePet(ctx: RequestContext, id: string, b: PetInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const before = await tx.query('SELECT name, species, breed, size, notes FROM app.pets WHERE id = $1 AND ended_at IS NULL FOR UPDATE', [id]);
      if (!before.rows[0]) throw notFound('Pet');
      await tx.query('UPDATE app.pets SET name = $2, species = $3, breed = $4, size = $5, notes = $6 WHERE id = $1', [id, b.name, b.species, b.breed ?? null, b.size ?? null, b.notes ?? null]);
      await this.log(tx, ctx, 'pet.update', 'pet', id, { before: before.rows[0], after: { ...b } });
    });
  }

  /** Encerra veículo ou pet (nada é apagado). */
  async endItem(ctx: RequestContext, table: 'vehicles' | 'pets', id: string, b: EndRecordInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await tx.query(`UPDATE app.${table} SET ended_at = now(), end_reason = $2 WHERE id = $1 AND ended_at IS NULL`, [id, b.reason]);
      if (!r.rowCount) throw notFound(table === 'vehicles' ? 'Veículo' : 'Pet');
      await this.log(tx, ctx, `${table === 'vehicles' ? 'vehicle' : 'pet'}.end`, table === 'vehicles' ? 'vehicle' : 'pet', id, { after: { reason: b.reason } });
    });
  }
}
