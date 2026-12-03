import { Injectable, NotFoundException } from '@nestjs/common';
import {
  DOCUMENT_ALERT_DAYS,
  RECENSUS_STALE_DAYS,
  defaultLabels,
  effectiveDeclared,
  effectiveLabels,
  type ConciergeKind,
  type HouseholdInput,
  type HouseholdView,
  type RegistryDashboard,
  type TenantProfileInput,
  type TenantProfileView,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService, type AuditEvent } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { mapPgError } from '../registry/registry.service';
import type { RequestContext } from '../tenancy/request-context';
import { todayBR } from '../staff/staff.service';

const notFound = (what: string) => new NotFoundException({ code: 'NOT_FOUND', message: `${what} não encontrado(a)` });

const HOUSEHOLD_SELECT = `
  SELECT u.id, u.occupancy_status, u.declared_count, u.declared_at, u.last_review_at, u.review_requested_at,
         (SELECT count(DISTINCT o.person_id) FROM app.occupancies o WHERE o.unit_id = u.id AND o.ends_on IS NULL AND o.is_resident) AS registered,
         (u.last_review_at < now() - make_interval(days => $2)
          OR (u.last_review_at IS NULL AND u.created_at < now() - make_interval(days => $2))) AS stale
  FROM app.units u WHERE u.id = $1 AND u.ended_at IS NULL`;

/** Perfil do contratante, composição do lar, recadastramento e painel de indicadores. */
@Injectable()
export class HouseholdService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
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

  // ---------- Perfil ----------
  async profile(ctx: RequestContext): Promise<TenantProfileView> {
    return this.tx(ctx, async (tx) => {
      const { rows } = await tx.query(
        'SELECT id, legal_name, trade_name, segment, subtype, concierge, label_structure, label_unit, contracted_units FROM app.tenants',
      );
      const t = rows[0];
      if (!t) throw notFound('Condomínio');
      return {
        id: t.id,
        legalName: t.legal_name,
        tradeName: t.trade_name,
        segment: t.segment,
        subtype: t.subtype,
        concierge: t.concierge as ConciergeKind | null,
        labels: effectiveLabels({ segment: t.segment, subtype: t.subtype, labelStructure: t.label_structure, labelUnit: t.label_unit }),
        defaultLabels: defaultLabels(t.segment, t.subtype),
        labelStructure: t.label_structure,
        labelUnit: t.label_unit,
        contractedUnits: t.contracted_units,
      };
    });
  }

  /** Só campos do perfil. Segmento, subtipo, CNPJ e unidades contratadas são do superadmin. */
  async updateProfile(ctx: RequestContext, b: TenantProfileInput): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const before = await tx.query('SELECT trade_name, concierge, label_structure, label_unit FROM app.tenants WHERE id = $1 FOR UPDATE', [ctx.tenantId]);
      if (!before.rows[0]) throw notFound('Condomínio');
      await tx.query('UPDATE app.tenants SET trade_name = $2, concierge = $3, label_structure = $4, label_unit = $5 WHERE id = $1', [
        ctx.tenantId,
        b.tradeName ?? null,
        b.concierge ?? null,
        b.labelStructure ?? null,
        b.labelUnit ?? null,
      ]);
      await this.log(tx, ctx, 'tenant.profile.update', 'tenant', ctx.tenantId, { before: before.rows[0], after: { ...b } });
    });
  }

  // ---------- Composição do lar ----------
  private view(r: Record<string, unknown>): HouseholdView {
    const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : null);
    return {
      unitId: r.id as string,
      occupancyStatus: r.occupancy_status as HouseholdView['occupancyStatus'],
      registeredCount: Number(r.registered),
      declaredCount: (r.declared_count as number | null) ?? null,
      declaredAt: iso(r.declared_at),
      lastReviewAt: iso(r.last_review_at),
      reviewRequestedAt: iso(r.review_requested_at),
      stale: Boolean(r.stale),
    };
  }

  async household(ctx: RequestContext, unitId: string): Promise<HouseholdView> {
    return this.tx(ctx, async (tx) => this.loadHousehold(tx, unitId));
  }

  private async loadHousehold(tx: pg.PoolClient, unitId: string): Promise<HouseholdView> {
    const { rows } = await tx.query(HOUSEHOLD_SELECT, [unitId, RECENSUS_STALE_DAYS]);
    if (!rows[0]) throw notFound('Unidade');
    return this.view(rows[0]);
  }

  /**
   * Situação e quantidade declarada. A quantidade nunca fica abaixo dos cadastrados:
   * se vier menor, a API corrige para o número de residentes cadastrados.
   */
  async setHousehold(ctx: RequestContext, unitId: string, b: HouseholdInput): Promise<HouseholdView> {
    return this.tx(ctx, async (tx) => {
      const before = await this.loadHousehold(tx, unitId);
      const declared = b.declaredCount === undefined || b.declaredCount === null ? null : effectiveDeclared(b.declaredCount, before.registeredCount);
      const status = b.occupancyStatus === undefined ? before.occupancyStatus : b.occupancyStatus;
      const keepDeclared = b.declaredCount === undefined;
      await tx.query(
        `UPDATE app.units SET occupancy_status = $2,
                declared_count = CASE WHEN $3 THEN declared_count ELSE $4::smallint END,
                declared_at    = CASE WHEN $3 THEN declared_at    WHEN $4::smallint IS NULL THEN NULL ELSE now() END,
                declared_by    = CASE WHEN $3 THEN declared_by    WHEN $4::smallint IS NULL THEN NULL ELSE $5::uuid END
         WHERE id = $1`,
        [unitId, status, keepDeclared, declared, ctx.userId],
      );
      const after = await this.loadHousehold(tx, unitId);
      await this.log(tx, ctx, 'unit.household.update', 'unit', unitId, {
        before: { occupancyStatus: before.occupancyStatus, declaredCount: before.declaredCount },
        after: { occupancyStatus: after.occupancyStatus, declaredCount: after.declaredCount, registeredCount: after.registeredCount },
      });
      return after;
    });
  }

  // ---------- Recadastramento ----------
  /** Abre a campanha: pede ao titular que confirme moradores, veículos e pets. Uma unidade ou todas as ativas. */
  async requestReview(ctx: RequestContext, unitId: string | null): Promise<{ requested: number }> {
    return this.tx(ctx, async (tx) => {
      const r = await tx.query<{ id: string }>(
        `UPDATE app.units SET review_requested_at = now() WHERE ended_at IS NULL AND ($1::uuid IS NULL OR id = $1) RETURNING id`,
        [unitId],
      );
      if (unitId && !r.rowCount) throw notFound('Unidade');
      if (!unitId) await tx.query('UPDATE app.tenants SET review_campaign_at = now() WHERE id = $1', [ctx.tenantId]);
      await this.log(tx, ctx, 'registry.review.request', 'unit', unitId, { after: { units: r.rowCount } });
      return { requested: r.rowCount ?? 0 };
    });
  }

  /** O titular confirma que os dados da unidade estão em dia. */
  async confirmReview(ctx: RequestContext, unitId: string): Promise<void> {
    await this.tx(ctx, async (tx) => {
      const r = await tx.query('UPDATE app.units SET last_review_at = now(), review_requested_at = NULL WHERE id = $1 AND ended_at IS NULL', [unitId]);
      if (!r.rowCount) throw notFound('Unidade');
      await this.log(tx, ctx, 'unit.review.confirm', 'unit', unitId);
    });
  }

  // ---------- Painel ----------
  async dashboard(ctx: RequestContext): Promise<RegistryDashboard> {
    return this.tx(ctx, async (tx) => {
      const today = todayBR();
      const { rows } = await tx.query(
        `WITH u AS (
           SELECT u.id, u.occupancy_status, u.declared_count, u.review_requested_at, u.last_review_at,
                  (SELECT count(DISTINCT o.person_id) FROM app.occupancies o WHERE o.unit_id = u.id AND o.ends_on IS NULL AND o.is_resident) AS registered,
                  EXISTS (SELECT 1 FROM app.occupancies o WHERE o.unit_id = u.id AND o.ends_on IS NULL AND o.is_financial_responsible) AS has_payer,
                  (u.last_review_at < now() - make_interval(days => $1)
                   OR (u.last_review_at IS NULL AND u.created_at < now() - make_interval(days => $1))) AS stale
           FROM app.units u WHERE u.ended_at IS NULL)
         SELECT count(*) AS total,
                count(*) FILTER (WHERE occupancy_status IN ('occupied_owner','occupied_tenant') OR (occupancy_status IS NULL AND registered > 0)) AS occupied,
                count(*) FILTER (WHERE occupancy_status IN ('vacant','for_rent','for_sale','under_renovation')) AS vacant,
                count(*) FILTER (WHERE occupancy_status IS NULL AND registered = 0) AS unknown,
                coalesce(sum(registered), 0) AS registered,
                coalesce(sum(greatest(coalesce(declared_count, 0), registered)), 0) AS declared,
                count(*) FILTER (WHERE NOT has_payer) AS no_payer,
                count(*) FILTER (WHERE stale) AS stale,
                count(*) FILTER (WHERE review_requested_at IS NOT NULL) AS pending_review,
                count(*) FILTER (WHERE campaign IS NOT NULL AND last_review_at >= campaign) AS done_review,
                (SELECT contracted_units FROM app.tenants) AS contracted,
                (SELECT count(*) FROM app.vehicles WHERE ended_at IS NULL) AS vehicles,
                (SELECT count(*) FROM app.pets WHERE ended_at IS NULL) AS pets,
                (SELECT count(*) FROM app.staff_assignments WHERE status = 'active') AS staff_active,
                (SELECT count(*) FROM app.staff_documents d JOIN app.staff_assignments s ON s.id = d.assignment_id
                  WHERE d.ended_at IS NULL AND s.status <> 'ended' AND d.expires_at < $2::date) AS docs_expired,
                (SELECT count(*) FROM app.staff_documents d JOIN app.staff_assignments s ON s.id = d.assignment_id
                  WHERE d.ended_at IS NULL AND s.status <> 'ended' AND d.expires_at >= $2::date AND d.expires_at <= $2::date + $3::int) AS docs_expiring
         FROM u CROSS JOIN (SELECT review_campaign_at AS campaign FROM app.tenants) t`,
        [RECENSUS_STALE_DAYS, today, DOCUMENT_ALERT_DAYS],
      );
      const r = rows[0];
      const total = Number(r.total);
      const done = Number(r.done_review);
      const campaign = r.done_review !== null && (await tx.query('SELECT review_campaign_at FROM app.tenants')).rows[0]?.review_campaign_at;
      return {
        units: { total: Number(r.total), contracted: r.contracted, occupied: Number(r.occupied), vacant: Number(r.vacant), unknown: Number(r.unknown) },
        residents: { registered: Number(r.registered), declared: Number(r.declared) },
        vehicles: Number(r.vehicles),
        pets: Number(r.pets),
        withoutFinancialResponsible: Number(r.no_payer),
        stale: Number(r.stale),
        reviewRequested: Number(r.pending_review),
        reviewDonePercent: campaign && total > 0 ? Math.round((done / total) * 100) : null,
        staff: { active: Number(r.staff_active), documentsExpiring: Number(r.docs_expiring), documentsExpired: Number(r.docs_expired) },
      };
    });
  }
}

