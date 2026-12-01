import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { HouseholdInput, HouseholdView, MyProfile, MyUnitSummary, PetInput, StaffDetail, StaffInput, StaffListItem, UnitDetail, VehicleInput } from '@s3c/contracts';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { RegistryService } from '../registry/registry.service';
import { StaffService } from '../staff/staff.service';
import type { RequestContext } from '../tenancy/request-context';
import { HouseholdService } from './household.service';

export interface MyUnitDetail {
  unit: UnitDetail;
  household: HouseholdView;
  staff: StaffListItem[];
  reviewRequested: boolean;
}

const notFound = (what: string) => new NotFoundException({ code: 'NOT_FOUND', message: `${what} não encontrado(a)` });

/**
 * "Minha unidade": o titular enxerga e edita só a própria unidade (memberships.unit_ids).
 * A RLS isola o condomínio; este serviço isola a unidade. Tudo delega aos serviços de gestão,
 * depois de conferir que o registro pertence à unidade do titular.
 */
@Injectable()
export class MyUnitService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly registry: RegistryService,
    private readonly household: HouseholdService,
    private readonly staff: StaffService,
  ) {}

  /** A unidade é do titular? Superadmin e gestão não passam por aqui (não têm unitIds). */
  private assertOwn(ctx: RequestContext, unitId: string) {
    if (!ctx.unitIds.includes(unitId)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Esta unidade não é sua' });
  }

  /** Veículo ou pet pertence à unidade? */
  private async assertItem(ctx: RequestContext, table: 'vehicles' | 'pets', unitId: string, id: string) {
    const r = await this.db.withTenant(ctx, (tx) => tx.query(`SELECT 1 FROM app.${table} WHERE id = $1 AND unit_id = $2 AND ended_at IS NULL`, [id, unitId]));
    if (!r.rowCount) throw notFound(table === 'vehicles' ? 'Veículo' : 'Pet');
  }

  async units(ctx: RequestContext): Promise<MyUnitSummary[]> {
    if (ctx.unitIds.length === 0) return [];
    return this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query(
        `SELECT id, code, kind, app.structure_path(structure_id) AS path, review_requested_at IS NOT NULL AS review
         FROM app.units WHERE id = ANY($1) AND ended_at IS NULL ORDER BY code`,
        [ctx.unitIds],
      );
      return rows.map((r) => ({ id: r.id, code: r.code, kind: r.kind, structurePath: r.path, reviewRequested: r.review }));
    });
  }

  async detail(ctx: RequestContext, unitId: string): Promise<MyUnitDetail> {
    this.assertOwn(ctx, unitId);
    const [unit, household, staff] = await Promise.all([
      this.registry.unit(ctx, unitId, false),
      this.household.household(ctx, unitId),
      this.staff.list(ctx, { scope: 'unit_staff', unitId }),
    ]);
    return { unit, household, staff, reviewRequested: Boolean(household.reviewRequestedAt) };
  }

  setHousehold(ctx: RequestContext, unitId: string, b: HouseholdInput) {
    this.assertOwn(ctx, unitId);
    return this.household.setHousehold(ctx, unitId, b);
  }

  confirmReview(ctx: RequestContext, unitId: string) {
    this.assertOwn(ctx, unitId);
    return this.household.confirmReview(ctx, unitId);
  }

  // ---------- Veículos e pets ----------
  addVehicle(ctx: RequestContext, unitId: string, b: VehicleInput) {
    this.assertOwn(ctx, unitId);
    return this.registry.addVehicle(ctx, unitId, { ...b, personId: undefined });
  }
  async updateVehicle(ctx: RequestContext, unitId: string, id: string, b: VehicleInput) {
    this.assertOwn(ctx, unitId);
    await this.assertItem(ctx, 'vehicles', unitId, id);
    return this.registry.updateVehicle(ctx, id, { ...b, personId: undefined });
  }
  async endVehicle(ctx: RequestContext, unitId: string, id: string, reason: string) {
    this.assertOwn(ctx, unitId);
    await this.assertItem(ctx, 'vehicles', unitId, id);
    return this.registry.endItem(ctx, 'vehicles', id, { reason });
  }
  addPet(ctx: RequestContext, unitId: string, b: PetInput) {
    this.assertOwn(ctx, unitId);
    return this.registry.addPet(ctx, unitId, b);
  }
  async updatePet(ctx: RequestContext, unitId: string, id: string, b: PetInput) {
    this.assertOwn(ctx, unitId);
    await this.assertItem(ctx, 'pets', unitId, id);
    return this.registry.updatePet(ctx, id, b);
  }
  async endPet(ctx: RequestContext, unitId: string, id: string, reason: string) {
    this.assertOwn(ctx, unitId);
    await this.assertItem(ctx, 'pets', unitId, id);
    return this.registry.endItem(ctx, 'pets', id, { reason });
  }

  // ---------- Colaboradores da unidade ----------
  /** Cadastra pessoa nova como colaborador da unidade (nunca liga uma pessoa já cadastrada de outro lar). */
  async addStaff(ctx: RequestContext, unitId: string, b: StaffInput) {
    this.assertOwn(ctx, unitId);
    return this.staff.create(ctx, b);
  }
  async staffDetail(ctx: RequestContext, unitId: string, id: string): Promise<StaffDetail> {
    this.assertOwn(ctx, unitId);
    await this.staff.assertUnitStaff(ctx, unitId, id);
    return this.staff.detail(ctx, id);
  }
  async staffStatus(ctx: RequestContext, unitId: string, id: string, action: 'suspend' | 'reactivate' | 'end', reason?: string) {
    this.assertOwn(ctx, unitId);
    await this.staff.assertUnitStaff(ctx, unitId, id);
    return this.staff.setStatus(ctx, id, action, reason);
  }

  // ---------- Perfil do morador ----------
  async profile(ctx: RequestContext): Promise<MyProfile> {
    return this.db.withTenant(ctx, async (tx) => {
      const p = await tx.query('SELECT id, full_name, directory_opt_in FROM app.people WHERE user_id = $1 AND ended_at IS NULL LIMIT 1', [ctx.userId]);
      if (p.rows[0]) return { personId: p.rows[0].id, fullName: p.rows[0].full_name, directoryOptIn: p.rows[0].directory_opt_in };
      const u = await tx.query('SELECT display_name FROM app.users WHERE id = $1', [ctx.userId]);
      return { personId: null, fullName: u.rows[0]?.display_name ?? '', directoryOptIn: false };
    });
  }

  async setDirectoryOptIn(ctx: RequestContext, optIn: boolean): Promise<void> {
    await this.db.withTenant(ctx, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `UPDATE app.people SET directory_opt_in = $2, directory_opt_in_at = now() WHERE user_id = $1 AND ended_at IS NULL RETURNING id`,
        [ctx.userId, optIn],
      );
      if (!r.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Seu cadastro de morador ainda não foi vinculado à sua conta. Fale com a administração.' });
      for (const row of r.rows) {
        await this.audit.record(tx, ctx, { action: 'person.directory_opt_in', resource: { type: 'person', id: row.id }, outcome: 'success', diff: { after: { optIn } } });
      }
    });
  }
}
