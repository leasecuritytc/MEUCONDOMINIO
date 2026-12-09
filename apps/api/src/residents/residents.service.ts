import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import {
  maskPlate,
  PRIVACY_VERSION,
  RESIDENT_MAX_PENDING_PER_UNIT,
  type CreatedResidentLink,
  type CreateResidentLinkInput,
  type RegistrationListItem,
  type RegistrationStatus,
  type ResidentLinkItem,
  type ResidentLinkPublicView,
  type ResidentSignup,
  type ResidentSignupData,
  type ResidentSignupSettings,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService, type AuditActor } from '../audit/audit.service';
import { newInviteToken, sha256 } from '../common/crypto';
import { config } from '../config';
import { DbService } from '../db/db.service';
import type { IdentityContext, RequestContext } from '../tenancy/request-context';

export interface PublicReq {
  ip: string;
  userAgent: string;
}

interface LinkRow {
  link_id: string;
  tenant_id: string;
  tenant_name: string;
  label: string;
  structure_id: string | null;
  expires_at: Date;
  usable: boolean;
}

const notFound = (what: string) => new NotFoundException({ code: 'NOT_FOUND', message: `${what} não encontrado(a)` });
const invalidLink = () => new NotFoundException({ code: 'INTAKE_INVALID', message: 'Link inválido. Confira o link recebido ou peça um novo ao síndico.' });

/**
 * Cartão de cadastro, etapa 2: link dos moradores.
 * Liberação pelo superadmin; links e aprovação pelo síndico/administração (people.write); envio público pelo token.
 * Toda gravação é auditada na mesma transação; nada é apagado.
 */
@Injectable()
export class ResidentsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  private url(token: string): string {
    return `${config.appUrl()}/cadastro-morador/${token}`;
  }

  // ---------- Superadmin: liberar o recurso ----------
  async setEnabled(id: IdentityContext, tenantId: string, enabled: boolean): Promise<ResidentSignupSettings> {
    return this.db.withPlatform(async (tx) => {
      const r = await tx.query<{ at: Date | null }>(
        `UPDATE app.tenants SET resident_signup_enabled_at = CASE WHEN $2 THEN coalesce(resident_signup_enabled_at, now()) END
          WHERE id = $1 RETURNING resident_signup_enabled_at AS at`,
        [tenantId, enabled],
      );
      if (!r.rowCount) throw notFound('Condomínio');
      const actor: AuditActor = {
        tenantId,
        userId: id.platformUserId ?? null,
        roles: ['platform_admin'],
        ip: id.ip,
        userAgent: id.userAgent,
        sessionId: id.sessionId,
      };
      await this.audit.record(tx, actor, {
        action: enabled ? 'platform.resident_signup.enable' : 'platform.resident_signup.disable',
        resource: { type: 'tenant', id: tenantId },
        outcome: 'success',
      });
      return { enabled: Boolean(r.rows[0]!.at), enabledAt: r.rows[0]!.at?.toISOString() ?? null };
    });
  }

  async platformSettings(tenantId: string): Promise<ResidentSignupSettings> {
    return this.db.withPlatform(async (tx) => {
      const r = await tx.query<{ at: Date | null }>('SELECT resident_signup_enabled_at AS at FROM app.tenants WHERE id = $1', [tenantId]);
      if (!r.rowCount) throw notFound('Condomínio');
      return { enabled: Boolean(r.rows[0]!.at), enabledAt: r.rows[0]!.at?.toISOString() ?? null };
    });
  }

  // ---------- Síndico / administração ----------
  async settings(ctx: RequestContext): Promise<ResidentSignupSettings> {
    return this.db.withTenant(ctx, async (tx) => {
      const r = await tx.query<{ at: Date | null }>('SELECT resident_signup_enabled_at AS at FROM app.tenants WHERE id = $1', [ctx.tenantId]);
      return { enabled: Boolean(r.rows[0]?.at), enabledAt: r.rows[0]?.at?.toISOString() ?? null };
    });
  }

  async createLink(
    ctx: RequestContext,
    b: Required<Pick<CreateResidentLinkInput, 'label'>> & { structureId?: string | null; validDays: number },
  ): Promise<CreatedResidentLink> {
    return this.db.withTenant(ctx, async (tx) => {
      const en = await tx.query('SELECT 1 FROM app.tenants WHERE id = $1 AND resident_signup_enabled_at IS NOT NULL', [ctx.tenantId]);
      if (!en.rowCount)
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'O cadastro de moradores por link ainda não foi liberado para este condomínio. Fale com a SECURITY3C.',
        });
      if (b.structureId) {
        const s = await tx.query('SELECT 1 FROM app.structures WHERE id = $1 AND ended_at IS NULL', [b.structureId]);
        if (!s.rowCount) throw notFound('Bloco');
      }
      const { token, hash } = newInviteToken();
      const { rows } = await tx.query<{ id: string; expires_at: Date }>(
        `INSERT INTO app.resident_links (tenant_id, token_hash, label, structure_id, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6)) RETURNING id, expires_at`,
        [ctx.tenantId, hash, b.label, b.structureId ?? null, ctx.userId || null, b.validDays],
      );
      await this.audit.record(tx, ctx, {
        action: 'resident_link.create',
        resource: { type: 'resident_link', id: rows[0]!.id },
        outcome: 'success',
        diff: { after: { label: b.label, structureId: b.structureId ?? null, validDays: b.validDays } },
      });
      return { id: rows[0]!.id, url: this.url(token), expiresAt: rows[0]!.expires_at.toISOString() };
    });
  }

  async links(ctx: RequestContext): Promise<ResidentLinkItem[]> {
    return this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query(
        `SELECT l.id, l.label, l.structure_id, app.structure_path(l.structure_id) AS structure_name, l.created_at, l.expires_at, l.ended_at,
                count(r.*) FILTER (WHERE r.status = 'pending')::int AS pending, count(r.*) FILTER (WHERE r.status = 'approved')::int AS approved
           FROM app.resident_links l
           LEFT JOIN app.resident_registrations r ON r.link_id = l.id
          GROUP BY l.id
          ORDER BY l.ended_at IS NOT NULL, l.created_at DESC`,
      );
      return rows.map((r) => ({
        id: r.id,
        label: r.label,
        structureId: r.structure_id,
        structureName: r.structure_id ? r.structure_name : null,
        createdAt: r.created_at.toISOString(),
        expiresAt: r.expires_at.toISOString(),
        endedAt: r.ended_at?.toISOString() ?? null,
        expired: r.expires_at.getTime() < Date.now(),
        pending: r.pending,
        approved: r.approved,
      }));
    });
  }

  async revokeLink(ctx: RequestContext, linkId: string): Promise<void> {
    await this.db.withTenant(ctx, async (tx) => {
      const r = await tx.query(
        `UPDATE app.resident_links SET ended_at = now(), end_reason = 'Revogado pela administração' WHERE id = $1 AND ended_at IS NULL`,
        [linkId],
      );
      if (!r.rowCount) throw notFound('Link');
      await this.audit.record(tx, ctx, { action: 'resident_link.revoke', resource: { type: 'resident_link', id: linkId }, outcome: 'success' });
    });
  }

  async registrations(ctx: RequestContext, status: RegistrationStatus): Promise<RegistrationListItem[]> {
    return this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query(
        `SELECT r.id, r.status, r.unit_id, r.data, r.submitted_at, r.reviewed_at, r.review_note, l.label AS link_label,
                concat_ws(' · ', app.structure_path(u.structure_id), u.code) AS unit_label,
                EXISTS (SELECT 1 FROM app.occupancies o WHERE o.unit_id = r.unit_id AND o.is_financial_responsible AND o.ends_on IS NULL) AS has_payer,
                (SELECT array_agg(DISTINCT lower(p.full_name)) FROM app.occupancies o JOIN app.people p ON p.id = o.person_id
                  WHERE o.unit_id = r.unit_id AND o.ends_on IS NULL) AS current_names,
                (SELECT array_agg(v.plate) FROM app.vehicles v WHERE v.plate = ANY (SELECT jsonb_array_elements(r.data->'vehicles')->>'plate') AND v.ended_at IS NULL) AS taken_plates
           FROM app.resident_registrations r
           JOIN app.units u ON u.id = r.unit_id
           JOIN app.resident_links l ON l.id = r.link_id
          WHERE r.status = $1
          ORDER BY r.submitted_at ${status === 'pending' ? 'ASC' : 'DESC'}
          LIMIT 300`,
        [status],
      );
      return rows.map((r) => {
        const d = r.data as ResidentSignupData;
        const warnings: string[] = [];
        if (r.status === 'pending') {
          if (r.has_payer && d.people.some((p) => p.isFinancialResponsible))
            warnings.push('A unidade já tem responsável pelo pagamento; ao aprovar, ele é trocado pelo informado aqui.');
          const names = new Set<string>(r.current_names ?? []);
          const dup = d.people.filter((p) => names.has(p.fullName.toLowerCase())).map((p) => p.fullName);
          if (dup.length) warnings.push(`Já vinculado(s) a esta unidade: ${dup.join(', ')}. Esses nomes não serão duplicados.`);
          if (r.taken_plates?.length)
            warnings.push(`Placa já cadastrada no condomínio: ${r.taken_plates.map(maskPlate).join(', ')}. Confira antes de aprovar.`);
        }
        return {
          id: r.id,
          status: r.status,
          unitId: r.unit_id,
          unitLabel: r.unit_label,
          linkLabel: r.link_label,
          submittedAt: r.submitted_at.toISOString(),
          reviewedAt: r.reviewed_at?.toISOString() ?? null,
          reviewNote: r.review_note,
          people: d.people.map((p) => ({
            fullName: p.fullName,
            relation: p.relation,
            phone: p.phone ?? null,
            email: p.email ?? null,
            isFinancialResponsible: Boolean(p.isFinancialResponsible),
          })),
          vehicles: d.vehicles.map((v) => ({ kind: v.kind, plateMasked: v.plate ? maskPlate(v.plate) : null, brand: v.brand, model: v.model, color: v.color })),
          warnings,
        };
      });
    });
  }

  /** Aprova: cria pessoas, vínculos e veículos na mesma transação. Nome já vinculado à unidade não é duplicado. */
  async approve(ctx: RequestContext, id: string): Promise<{ people: number; vehicles: number }> {
    return this.db.withTenant(ctx, async (tx) => {
      const r = await tx.query<{ unit_id: string; data: ResidentSignupData }>(
        `SELECT r.unit_id, r.data FROM app.resident_registrations r JOIN app.units u ON u.id = r.unit_id AND u.ended_at IS NULL
          WHERE r.id = $1 AND r.status = 'pending' FOR UPDATE OF r`,
        [id],
      );
      const reg = r.rows[0];
      if (!reg) throw notFound('Cadastro pendente');
      const d = reg.data;
      const existing = await tx.query<{ person_id: string; name: string }>(
        `SELECT o.person_id, lower(p.full_name) AS name FROM app.occupancies o JOIN app.people p ON p.id = o.person_id WHERE o.unit_id = $1 AND o.ends_on IS NULL`,
        [reg.unit_id],
      );
      const known = new Map(existing.rows.map((e) => [e.name, e.person_id]));
      let createdPeople = 0;
      const payer = d.people.find((p) => p.isFinancialResponsible);
      if (payer)
        await tx.query('UPDATE app.occupancies SET is_financial_responsible = false WHERE unit_id = $1 AND is_financial_responsible AND ends_on IS NULL', [
          reg.unit_id,
        ]);
      for (const p of d.people) {
        let personId = known.get(p.fullName.toLowerCase());
        if (!personId) {
          const ins = await tx.query<{ id: string }>(`INSERT INTO app.people (tenant_id, full_name, email, phone) VALUES ($1, $2, $3, $4) RETURNING id`, [
            ctx.tenantId,
            p.fullName,
            p.email ?? null,
            p.phone ?? null,
          ]);
          personId = ins.rows[0]!.id;
          createdPeople++;
          const occ = await tx.query<{ id: string }>(
            `INSERT INTO app.occupancies (tenant_id, unit_id, person_id, relation, is_financial_responsible, is_resident) VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
            [ctx.tenantId, reg.unit_id, personId, p.relation, p === payer],
          );
          await this.audit.record(tx, ctx, {
            action: 'occupancy.create',
            resource: { type: 'occupancy', id: occ.rows[0]!.id },
            outcome: 'success',
            diff: { after: { unitId: reg.unit_id, personId, relation: p.relation, isFinancialResponsible: p === payer, source: 'resident_link' } },
          });
        } else if (p === payer) {
          await tx.query(
            'UPDATE app.occupancies SET is_financial_responsible = true WHERE unit_id = $1 AND person_id = $2 AND ends_on IS NULL AND relation <> $3',
            [reg.unit_id, personId, 'dependent'],
          );
        }
      }
      for (const v of d.vehicles) {
        if (v.plate) {
          const taken = await tx.query('SELECT 1 FROM app.vehicles WHERE plate = $1 AND ended_at IS NULL', [v.plate]);
          if (taken.rowCount)
            throw new ConflictException({
              code: 'CONFLICT',
              message: `A placa ${maskPlate(v.plate)} já está cadastrada no condomínio. Encerre o registro antigo ou recuse este cadastro.`,
            });
        }
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO app.vehicles (tenant_id, unit_id, kind, plate, brand, model, color) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [ctx.tenantId, reg.unit_id, v.kind, v.plate ?? null, v.brand ?? null, v.model ?? null, v.color ?? null],
        );
        await this.audit.record(tx, ctx, {
          action: 'vehicle.create',
          resource: { type: 'vehicle', id: ins.rows[0]!.id },
          outcome: 'success',
          diff: { after: { unitId: reg.unit_id, kind: v.kind, plate: v.plate ?? null, source: 'resident_link' } },
        });
      }
      await tx.query(`UPDATE app.resident_registrations SET status = 'approved', reviewed_by = $2, reviewed_at = now() WHERE id = $1`, [
        id,
        ctx.userId || null,
      ]);
      await this.audit.record(tx, ctx, {
        action: 'resident_registration.approve',
        resource: { type: 'resident_registration', id },
        outcome: 'success',
        diff: { after: { unitId: reg.unit_id, people: createdPeople, vehicles: d.vehicles.length } },
      });
      return { people: createdPeople, vehicles: d.vehicles.length };
    });
  }

  async reject(ctx: RequestContext, id: string, reason: string): Promise<void> {
    await this.db.withTenant(ctx, async (tx) => {
      const r = await tx.query(
        `UPDATE app.resident_registrations SET status = 'rejected', reviewed_by = $2, reviewed_at = now(), review_note = $3 WHERE id = $1 AND status = 'pending'`,
        [id, ctx.userId || null, reason],
      );
      if (!r.rowCount) throw notFound('Cadastro pendente');
      await this.audit.record(tx, ctx, {
        action: 'resident_registration.reject',
        resource: { type: 'resident_registration', id },
        outcome: 'success',
        diff: { after: { reason } },
      });
    });
  }

  // ---------- Público (morador) ----------
  private async resolve(token: string): Promise<LinkRow> {
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) throw invalidLink();
    const { rows } = await this.db.queryWithoutTenant<LinkRow>('SELECT * FROM app.resident_link_by_token($1)', [sha256(token)]);
    const l = rows[0];
    if (!l) throw invalidLink();
    if (!l.usable) throw new GoneException({ code: 'INTAKE_EXPIRED', message: 'Este link não está mais ativo. Peça um novo ao síndico ou à administração.' });
    return l;
  }

  private publicActor(l: LinkRow, req: PublicReq): AuditActor {
    return { tenantId: l.tenant_id, userId: null, roles: [], ip: req.ip, userAgent: req.userAgent, sessionId: null };
  }

  async publicView(token: string): Promise<ResidentLinkPublicView> {
    const l = await this.resolve(token);
    return this.db.withTenant({ tenantId: l.tenant_id, userId: '' }, async (tx) => {
      const { rows } = await tx.query<{ id: string; code: string; grp: string | null }>(
        `SELECT u.id, u.code, app.structure_path(u.structure_id) AS grp FROM app.units u
          WHERE u.ended_at IS NULL AND ($1::uuid IS NULL OR u.structure_id = $1 OR u.structure_id IN (
                  WITH RECURSIVE d AS (SELECT id FROM app.structures WHERE id = $1 UNION ALL SELECT s.id FROM app.structures s JOIN d ON s.parent_id = d.id) SELECT id FROM d))
          ORDER BY grp NULLS FIRST, length(u.code), u.code
          LIMIT 5000`,
        [l.structure_id],
      );
      return {
        tenantName: l.tenant_name,
        label: l.label,
        groupName: l.structure_id ? ((await tx.query<{ p: string }>('SELECT app.structure_path($1) AS p', [l.structure_id])).rows[0]?.p ?? null) : null,
        expiresAt: new Date(l.expires_at).toISOString(),
        units: rows.map((u) => ({ id: u.id, code: u.code, group: u.grp })),
        privacyVersion: PRIVACY_VERSION,
      };
    });
  }

  async submit(token: string, b: ResidentSignup, req: PublicReq): Promise<{ submittedAt: string }> {
    const l = await this.resolve(token);
    return this.db.withTenant({ tenantId: l.tenant_id, userId: '' }, async (tx) => {
      const unit = await tx.query(
        `SELECT 1 FROM app.units u WHERE u.id = $1 AND u.ended_at IS NULL AND ($2::uuid IS NULL OR u.structure_id = $2 OR u.structure_id IN (
           WITH RECURSIVE d AS (SELECT id FROM app.structures WHERE id = $2 UNION ALL SELECT s.id FROM app.structures s JOIN d ON s.parent_id = d.id) SELECT id FROM d))`,
        [b.unitId, l.structure_id],
      );
      if (!unit.rowCount)
        throw new BadRequestException({
          code: 'VALIDATION',
          message: 'Unidade inválida para este link',
          issues: [{ path: 'unitId', message: 'Escolha a sua unidade na lista' }],
        });
      const pending = await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM app.resident_registrations WHERE unit_id = $1 AND status = 'pending'`, [
        b.unitId,
      ]);
      if (pending.rows[0]!.n >= RESIDENT_MAX_PENDING_PER_UNIT)
        throw new ConflictException({ code: 'CONFLICT', message: 'Esta unidade já tem cadastros aguardando aprovação. Aguarde o síndico conferir.' });
      const data: ResidentSignupData = { people: b.people, vehicles: b.vehicles };
      const { rows } = await tx.query<{ id: string; submitted_at: Date }>(
        `INSERT INTO app.resident_registrations (tenant_id, link_id, unit_id, data, privacy_version, submit_ip, submit_ua)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, submitted_at`,
        [l.tenant_id, l.link_id, b.unitId, JSON.stringify(data), b.privacyVersion, req.ip.slice(0, 64), req.userAgent.slice(0, 300)],
      );
      await this.audit.record(tx, this.publicActor(l, req), {
        action: 'resident_registration.submit',
        resource: { type: 'resident_registration', id: rows[0]!.id },
        outcome: 'success',
        diff: { after: { unitId: b.unitId, people: b.people.length, vehicles: b.vehicles.length, privacyVersion: b.privacyVersion } },
      });
      return { submittedAt: rows[0]!.submitted_at.toISOString() };
    });
  }
}
