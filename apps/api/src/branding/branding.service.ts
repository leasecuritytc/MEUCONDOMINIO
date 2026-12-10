import { ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  BRANDING_DEFAULT,
  platformLogoUrl,
  tenantLogoUrl,
  validateLogo,
  type BrandingInput,
  type BrandingResetInput,
  type LogoMime,
  type PlatformBrandingView,
  type TenantBrandingView,
} from '@s3c/contracts';
import { createHash } from 'node:crypto';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import type { RequestContext } from '../tenancy/request-context';

export interface BrandingActor {
  userId: string;
  ip: string;
  userAgent: string;
  sessionId: string | null;
}

export interface BrandingLogo {
  mime: LogoMime;
  bytes: Buffer;
  sha256: string;
}

const COLS = 'tenant_id, primary_color, secondary_color, accent_color, logo_mime, logo_alt, logo_sha256, octet_length(logo_bytes) AS logo_size, is_default, version, updated_at';
const tenantNotFound = () => new NotFoundException({ code: 'NOT_FOUND', message: 'Condomínio não encontrado' });
const stale = () => new ConflictException({ code: 'CONFLICT', message: 'A identidade foi alterada por outra sessão. Recarregue a página e confira antes de gravar.' });

type Row = Record<string, unknown> | undefined;

function base(tenantId: string, r: Row, logoUrl: (v: number) => string): TenantBrandingView {
  if (!r) {
    return { tenantId, ...BRANDING_DEFAULT, logoUrl: null, logoAlt: null, logoMime: null, isDefault: true, version: 0, updatedAt: null };
  }
  const version = Number(r.version);
  return {
    tenantId,
    primaryColor: r.primary_color as string,
    secondaryColor: r.secondary_color as string,
    accentColor: r.accent_color as string,
    logoUrl: r.logo_mime ? logoUrl(version) : null,
    logoAlt: (r.logo_alt as string | null) ?? null,
    logoMime: (r.logo_mime as LogoMime | null) ?? null,
    isDefault: Boolean(r.is_default),
    version,
    updatedAt: (r.updated_at as Date).toISOString(),
  };
}

/** Resumo para a auditoria: cores e impressão digital do logo (os bytes nunca vão para o log). */
function auditShape(v: TenantBrandingView, sha: string | null) {
  return { primaryColor: v.primaryColor, secondaryColor: v.secondaryColor, accentColor: v.accentColor, logoMime: v.logoMime, logoSha256: sha, logoAlt: v.logoAlt, isDefault: v.isDefault };
}

/**
 * Identidade visual por condomínio (ADR-0024). Todo o condomínio lê; só o superadmin único grava,
 * pelas rotas /platform (conexão s3c_platform), com auditoria na cadeia do condomínio.
 */
@Injectable()
export class BrandingService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Lado do condomínio (somente leitura) ----------

  forTenant(ctx: RequestContext): Promise<TenantBrandingView> {
    return this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query(`SELECT ${COLS} FROM app.tenant_branding`);
      return base(ctx.tenantId, rows[0], tenantLogoUrl);
    });
  }

  async tenantLogo(ctx: RequestContext): Promise<BrandingLogo> {
    const row = await this.db.withTenant(ctx, async (tx) => (await tx.query('SELECT logo_mime, logo_bytes, logo_sha256 FROM app.tenant_branding WHERE logo_bytes IS NOT NULL')).rows[0]);
    if (!row) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Este condomínio usa o logo padrão' });
    return { mime: row.logo_mime, bytes: row.logo_bytes, sha256: row.logo_sha256 };
  }

  // ---------- Lado do superadmin ----------

  private async load(tx: pg.PoolClient, tenantId: string, lock = false) {
    const t = await tx.query(`SELECT legal_name FROM app.tenants WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [tenantId]);
    if (!t.rows[0]) throw tenantNotFound();
    const { rows } = await tx.query(`SELECT ${COLS} FROM app.tenant_branding WHERE tenant_id = $1${lock ? ' FOR UPDATE' : ''}`, [tenantId]);
    const r = rows[0];
    const view: PlatformBrandingView = {
      ...base(tenantId, r, (v) => platformLogoUrl(tenantId, v)),
      tenantName: t.rows[0].legal_name as string,
      logoSizeBytes: r?.logo_size != null ? Number(r.logo_size) : null,
    };
    return { view, sha: (r?.logo_sha256 as string | null) ?? null, exists: Boolean(r) };
  }

  forPlatform(tenantId: string): Promise<PlatformBrandingView> {
    return this.db.withPlatform(async (tx) => (await this.load(tx, tenantId)).view);
  }

  async platformLogo(tenantId: string): Promise<BrandingLogo> {
    const row = await this.db.withPlatform(async (tx) => (await tx.query('SELECT logo_mime, logo_bytes, logo_sha256 FROM app.tenant_branding WHERE tenant_id = $1 AND logo_bytes IS NOT NULL', [tenantId])).rows[0]);
    if (!row) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Este condomínio usa o logo padrão' });
    return { mime: row.logo_mime, bytes: row.logo_bytes, sha256: row.logo_sha256 };
  }

  /** Grava cores e logo. Confere a versão lida pelo painel (sem sobrescrever às cegas). */
  async save(actor: BrandingActor, tenantId: string, input: BrandingInput): Promise<PlatformBrandingView> {
    let logo: BrandingLogo | null = null;
    if (typeof input.logo === 'object') {
      const bytes = Buffer.from(input.logo.base64, 'base64');
      const checked = validateLogo(bytes);
      if (!checked.ok) throw new HttpException({ code: 'UNSUPPORTED_MEDIA', message: checked.message, fields: { logo: checked.message } }, HttpStatus.UNPROCESSABLE_ENTITY);
      logo = { mime: checked.mime, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
    }
    return this.db.withPlatform(async (tx) => {
      const cur = await this.load(tx, tenantId, true);
      if (cur.view.version !== input.version) throw stale();

      const colors = [tenantId, input.primaryColor, input.secondaryColor, input.accentColor, actor.userId];
      if (!cur.exists) {
        await tx.query(
          `INSERT INTO app.tenant_branding (tenant_id, primary_color, secondary_color, accent_color, updated_by, logo_mime, logo_bytes, logo_sha256, logo_alt)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [...colors, logo?.mime ?? null, logo?.bytes ?? null, logo?.sha256 ?? null, typeof input.logo === 'object' ? input.logo.alt : null],
        );
      } else {
        const set = 'primary_color = $2, secondary_color = $3, accent_color = $4, updated_by = $5, is_default = false, version = version + 1, updated_at = now()';
        if (input.logo === 'keep') {
          // Mantém o logo atual; troca só o texto alternativo, se veio e se há logo.
          await tx.query(`UPDATE app.tenant_branding SET ${set}, logo_alt = CASE WHEN logo_bytes IS NULL THEN NULL ELSE coalesce($6::text, logo_alt) END WHERE tenant_id = $1`, [
            ...colors,
            input.logoAlt ?? null,
          ]);
        } else if (input.logo === 'remove') {
          await tx.query(`UPDATE app.tenant_branding SET ${set}, logo_mime = NULL, logo_bytes = NULL, logo_sha256 = NULL, logo_alt = NULL WHERE tenant_id = $1`, colors);
        } else {
          await tx.query(`UPDATE app.tenant_branding SET ${set}, logo_mime = $6, logo_bytes = $7, logo_sha256 = $8, logo_alt = $9 WHERE tenant_id = $1`, [
            ...colors,
            logo!.mime,
            logo!.bytes,
            logo!.sha256,
            input.logo.alt,
          ]);
        }
      }
      const after = await this.load(tx, tenantId);
      await this.record(tx, actor, tenantId, 'branding.update', { before: auditShape(cur.view, cur.sha), after: auditShape(after.view, after.sha) });
      return after.view;
    });
  }

  /** Volta à identidade da SECURITY3C com motivo. Mantém a linha (histórico de versões e auditoria). */
  async reset(actor: BrandingActor, tenantId: string, input: BrandingResetInput): Promise<PlatformBrandingView> {
    return this.db.withPlatform(async (tx) => {
      const cur = await this.load(tx, tenantId, true);
      if (cur.view.version !== input.version) throw stale();
      if (!cur.exists || cur.view.isDefault) return cur.view;
      await tx.query(
        `UPDATE app.tenant_branding SET primary_color = $2, secondary_color = $3, accent_color = $4,
                logo_mime = NULL, logo_bytes = NULL, logo_sha256 = NULL, logo_alt = NULL,
                is_default = true, version = version + 1, updated_by = $5, updated_at = now()
         WHERE tenant_id = $1`,
        [tenantId, BRANDING_DEFAULT.primaryColor, BRANDING_DEFAULT.secondaryColor, BRANDING_DEFAULT.accentColor, actor.userId],
      );
      const after = await this.load(tx, tenantId);
      await this.record(tx, actor, tenantId, 'branding.reset', { before: auditShape(cur.view, cur.sha), after: { ...auditShape(after.view, after.sha), reason: input.reason } });
      return after.view;
    });
  }

  private record(tx: pg.PoolClient, a: BrandingActor, tenantId: string, action: string, diff: { before: Record<string, unknown>; after: Record<string, unknown> }) {
    return this.audit.record(
      tx,
      { tenantId, userId: a.userId, roles: ['platform_admin'], ip: a.ip, userAgent: a.userAgent, sessionId: a.sessionId },
      { action, resource: { type: 'tenant_branding', id: tenantId }, outcome: 'success', diff },
    );
  }
}
