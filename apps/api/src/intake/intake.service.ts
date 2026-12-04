import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import {
  INTAKE_FILE_KINDS,
  INTAKE_FILE_MIMES,
  INTAKE_MAX_FILE_BYTES,
  INTAKE_MAX_FILES,
  INTAKE_STATUS_LABELS,
  PRIVACY_VERSION,
  PROPERTY_KIND_TO_SUBTYPE,
  amenityLabel,
  intakeGroupUnits,
  intakeProgress,
  intakeStructureWarnings,
  intakeGroupSummary,
  intakeTotalUnits,
  propertyIntakeDataSchema,
  safeFileName,
  sniffIntakeMime,
  type ApproveIntakeResponse,
  type CreateIntakeResponse,
  type IntakeDetail,
  type IntakeDraftRequest,
  type IntakeFileKind,
  type IntakeFileMime,
  type IntakeFileView,
  type IntakeListItem,
  type IntakePublicView,
  type IntakeStatus,
  type PropertyIntakeData,
  type PropertyIntakeDraft,
} from "@s3c/contracts";
import { createHash, randomUUID } from "node:crypto";
import type { ReadStream } from "node:fs";
import type pg from "pg";
import { AuditService, type AuditActor } from "../audit/audit.service";
import { newInviteToken, sha256 } from "../common/crypto";
import { config } from "../config";
import { DbService } from "../db/db.service";
import { InvitationsService } from "../invitations/invitations.service";
import type { IdentityContext } from "../tenancy/request-context";
import { IntakeStorage } from "./intake.storage";

export interface PublicReq {
  ip: string;
  userAgent: string;
}

interface IntakeRow {
  id: string;
  label: string;
  contact_name: string | null;
  status: IntakeStatus;
  data: PropertyIntakeDraft;
  expires_at: Date;
  created_at: Date;
  first_opened_at: Date | null;
  last_saved_at: Date | null;
  submitted_at: Date | null;
  review_note: string | null;
  reviewed_at: Date | null;
  tenant_id: string | null;
  file_count: number;
}

interface FileRow {
  id: string;
  kind: IntakeFileKind;
  original_name: string;
  mime: IntakeFileMime;
  size_bytes: number;
  uploaded_at: Date;
}

const ERR = {
  invalid: () =>
    new NotFoundException({
      code: "INTAKE_INVALID",
      message: "Link inválido. Peça um novo link à SECURITY3C.",
    }),
  locked: () =>
    new ConflictException({
      code: "INTAKE_LOCKED",
      message: "Esta ficha já foi enviada e não pode mais ser alterada.",
    }),
  expired: () =>
    new GoneException({
      code: "INTAKE_EXPIRED",
      message:
        "Este link expirou. Peça um novo link à SECURITY3C; o que já foi preenchido continua salvo.",
    }),
  tooMany: () =>
    new BadRequestException({
      code: "VALIDATION",
      message: `Limite de ${INTAKE_MAX_FILES} anexos. Remova um para enviar outro.`,
    }),
  notFound: () =>
    new NotFoundException({
      code: "NOT_FOUND",
      message: "Ficha não encontrada",
    }),
};

function mapDbError(err: unknown): never {
  const code = (err as { code?: string }).code;
  if (code === "S4001") throw ERR.invalid();
  if (code === "S4002") throw ERR.locked();
  if (code === "S4003") throw ERR.expired();
  if (code === "S4004") throw ERR.tooMany();
  throw err;
}

const TOKEN_RE = /^[A-Za-z0-9_-]{40,64}$/;
const fileView = (f: FileRow): IntakeFileView => ({
  id: f.id,
  kind: f.kind,
  name: f.original_name,
  mime: f.mime,
  sizeBytes: f.size_bytes,
  uploadedAt: f.uploaded_at.toISOString(),
});

/** Remove do rascunho o que não é das seções conhecidas (a validação completa acontece no envio). */
function draftOf(data: Record<string, unknown>): PropertyIntakeDraft {
  return data as PropertyIntakeDraft;
}

@Injectable()
export class IntakeService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly invitations: InvitationsService,
    private readonly storage: IntakeStorage,
  ) {}

  private url(token: string): string {
    return `${config.appUrl()}/ficha/${token}`;
  }

  private platformActor(
    id: IdentityContext,
    tenantId: string | null = null,
  ): AuditActor {
    return {
      tenantId,
      userId: id.platformUserId ?? null,
      roles: ["platform_admin"],
      ip: id.ip,
      userAgent: id.userAgent,
      sessionId: id.sessionId,
    };
  }

  private publicActor(req: PublicReq): AuditActor {
    return {
      tenantId: null,
      userId: null,
      roles: [],
      ip: req.ip,
      userAgent: req.userAgent,
      sessionId: null,
    };
  }

  private hash(token: string): string {
    if (!TOKEN_RE.test(token)) throw ERR.invalid();
    return sha256(token);
  }

  /** Transação no usuário s3c_app sem condomínio: só as funções públicas da ficha e a auditoria global. */
  private publicTx<T>(fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
    return this.db.withTenant({ tenantId: "", userId: "" }, async (tx) => {
      try {
        return await fn(tx);
      } catch (err) {
        mapDbError(err);
      }
    });
  }

  // =================== Superadmin ===================

  async create(
    id: IdentityContext,
    b: { label: string; contactName?: string; validDays: number },
  ): Promise<CreateIntakeResponse> {
    const { token, hash } = newInviteToken();
    return this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query<{ id: string; expires_at: Date }>(
        `INSERT INTO app.property_intakes (token_hash, label, contact_name, expires_at, created_by)
         VALUES ($1, $2, $3, now() + make_interval(days => $4), $5) RETURNING id, expires_at`,
        [hash, b.label, b.contactName ?? null, b.validDays, id.platformUserId],
      );
      const row = rows[0]!;
      await this.audit.record(tx, this.platformActor(id), {
        action: "platform.intake.create",
        resource: { type: "property_intake", id: row.id },
        outcome: "success",
        diff: { after: { label: b.label, validDays: b.validDays } },
      });
      return {
        id: row.id,
        url: this.url(token),
        expiresAt: row.expires_at.toISOString(),
      };
    });
  }

  private toListItem(r: IntakeRow): IntakeListItem {
    const d = r.data ?? {};
    return {
      id: r.id,
      label: r.label,
      contactName: r.contact_name,
      status: r.status,
      expired:
        ["open", "returned"].includes(r.status) &&
        r.expires_at.getTime() <= Date.now(),
      expiresAt: r.expires_at.toISOString(),
      createdAt: r.created_at.toISOString(),
      firstOpenedAt: r.first_opened_at?.toISOString() ?? null,
      lastSavedAt: r.last_saved_at?.toISOString() ?? null,
      submittedAt: r.submitted_at?.toISOString() ?? null,
      progress: intakeProgress(d, Number(r.file_count)),
      legalName:
        typeof d.identification?.legalName === "string"
          ? d.identification.legalName
          : null,
      totalUnits: safeTotal(d),
      tenantId: r.tenant_id,
    };
  }

  private static readonly SELECT = `SELECT i.id, i.label, i.contact_name, i.status, i.data, i.expires_at, i.created_at, i.first_opened_at,
      i.last_saved_at, i.submitted_at, i.review_note, i.reviewed_at, i.tenant_id,
      (SELECT count(*) FROM app.property_intake_files f WHERE f.intake_id = i.id AND f.ended_at IS NULL)::int AS file_count
    FROM app.property_intakes i`;

  async list(): Promise<IntakeListItem[]> {
    return this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query<IntakeRow>(
        `${IntakeService.SELECT} ORDER BY i.created_at DESC LIMIT 300`,
      );
      return rows.map((r) => this.toListItem(r));
    });
  }

  private async files(
    tx: pg.PoolClient,
    intakeId: string,
  ): Promise<IntakeFileView[]> {
    const { rows } = await tx.query<FileRow>(
      `SELECT id, kind, original_name, mime, size_bytes, uploaded_at FROM app.property_intake_files
       WHERE intake_id = $1 AND ended_at IS NULL ORDER BY uploaded_at`,
      [intakeId],
    );
    return rows.map(fileView);
  }

  async detail(id: string): Promise<IntakeDetail> {
    return this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query<IntakeRow>(
        `${IntakeService.SELECT} WHERE i.id = $1`,
        [id],
      );
      const r = rows[0];
      if (!r) throw ERR.notFound();
      const files = await this.files(tx, id);
      const parsed = propertyIntakeDataSchema.safeParse(r.data);
      const issues = parsed.success
        ? []
        : parsed.error.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          }));
      const warnings: string[] = [];
      if (!files.some((f) => f.kind === "floor_plan" || f.kind === "sketch"))
        warnings.push("Sem planta baixa nem croqui anexado.");
      if (!files.some((f) => f.kind === "photo"))
        warnings.push("Sem fotos do condomínio.");
      warnings.push(...intakeStructureWarnings(r.data ?? {}));
      if (parsed.success) {
        const dup = await tx.query(
          "SELECT 1 FROM app.tenants WHERE cnpj = $1",
          [parsed.data.identification.cnpj.replace(/\D/g, "")],
        );
        if (dup.rowCount)
          issues.push({
            path: "identification.cnpj",
            message: "Já existe um contratante com este CNPJ",
          });
      }
      return {
        ...this.toListItem(r),
        data: r.data,
        reviewNote: r.review_note,
        reviewedAt: r.reviewed_at?.toISOString() ?? null,
        files,
        issues,
        warnings,
      };
    });
  }

  /** Lê um anexo para o superadmin baixar. */
  async openFile(
    intakeId: string,
    fileId: string,
  ): Promise<{ stream: ReadStream; mime: string; name: string; size: number }> {
    const f = await this.db.withPlatform(async (tx) => {
      const { rows } = await tx.query<{
        storage_key: string;
        mime: string;
        original_name: string;
        size_bytes: number;
      }>(
        "SELECT storage_key, mime, original_name, size_bytes FROM app.property_intake_files WHERE id = $1 AND intake_id = $2 AND ended_at IS NULL",
        [fileId, intakeId],
      );
      return rows[0];
    });
    if (!f) throw ERR.notFound();
    return {
      stream: this.storage.read(f.storage_key),
      mime: f.mime,
      name: f.original_name,
      size: f.size_bytes,
    };
  }

  private async lockForReview(
    tx: pg.PoolClient,
    id: string,
    allowed: IntakeStatus[],
  ): Promise<IntakeRow> {
    const { rows } = await tx.query<IntakeRow>(
      `${IntakeService.SELECT} WHERE i.id = $1 FOR UPDATE OF i`,
      [id],
    );
    const r = rows[0];
    if (!r) throw ERR.notFound();
    if (!allowed.includes(r.status)) {
      throw new ConflictException({
        code: "CONFLICT",
        message: `Ação indisponível: ficha com situação “${INTAKE_STATUS_LABELS[r.status]}”`,
      });
    }
    return r;
  }

  async revoke(id: IdentityContext, intakeId: string): Promise<void> {
    await this.db.withPlatform(async (tx) => {
      const r = await this.lockForReview(tx, intakeId, [
        "open",
        "returned",
        "submitted",
      ]);
      await tx.query(
        `UPDATE app.property_intakes SET status = 'revoked', reviewed_by = $2, reviewed_at = now() WHERE id = $1`,
        [intakeId, id.platformUserId],
      );
      await this.audit.record(tx, this.platformActor(id), {
        action: "platform.intake.revoke",
        resource: { type: "property_intake", id: intakeId },
        outcome: "success",
        diff: { before: { status: r.status }, after: { status: "revoked" } },
      });
    });
  }

  /** Novo link (o anterior deixa de valer). Para link perdido ou expirado; o rascunho é mantido. */
  async reissue(
    id: IdentityContext,
    intakeId: string,
    validDays: number,
  ): Promise<CreateIntakeResponse> {
    const { token, hash } = newInviteToken();
    return this.db.withPlatform(async (tx) => {
      await this.lockForReview(tx, intakeId, ["open", "returned"]);
      const { rows } = await tx.query<{ expires_at: Date }>(
        `UPDATE app.property_intakes SET token_hash = $2, expires_at = now() + make_interval(days => $3) WHERE id = $1 RETURNING expires_at`,
        [intakeId, hash, validDays],
      );
      await this.audit.record(tx, this.platformActor(id), {
        action: "platform.intake.reissue",
        resource: { type: "property_intake", id: intakeId },
        outcome: "success",
        diff: { after: { validDays } },
      });
      return {
        id: intakeId,
        url: this.url(token),
        expiresAt: rows[0]!.expires_at.toISOString(),
      };
    });
  }

  /** Devolve ao síndico com observação; o mesmo link volta a aceitar edição. */
  async returnForCorrection(
    id: IdentityContext,
    intakeId: string,
    b: { note: string; extendDays: number },
  ): Promise<void> {
    await this.db.withPlatform(async (tx) => {
      await this.lockForReview(tx, intakeId, ["submitted"]);
      await tx.query(
        `UPDATE app.property_intakes SET status = 'returned', review_note = $2, reviewed_by = $3, reviewed_at = now(),
           expires_at = greatest(expires_at, now() + make_interval(days => $4))
         WHERE id = $1`,
        [intakeId, b.note, id.platformUserId, b.extendDays],
      );
      await this.audit.record(tx, this.platformActor(id), {
        action: "platform.intake.return",
        resource: { type: "property_intake", id: intakeId },
        outcome: "success",
        diff: { after: { status: "returned", note: b.note } },
      });
    });
  }

  async reject(
    id: IdentityContext,
    intakeId: string,
    reason: string,
  ): Promise<void> {
    await this.db.withPlatform(async (tx) => {
      await this.lockForReview(tx, intakeId, ["submitted", "open", "returned"]);
      await tx.query(
        `UPDATE app.property_intakes SET status = 'rejected', review_note = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1`,
        [intakeId, reason, id.platformUserId],
      );
      await this.audit.record(tx, this.platformActor(id), {
        action: "platform.intake.reject",
        resource: { type: "property_intake", id: intakeId },
        outcome: "success",
        diff: { after: { status: "rejected", reason } },
      });
    });
  }

  /**
   * Aprova: cria o contratante (em teste), a estrutura, as unidades, as áreas comuns e o convite do síndico,
   * tudo numa transação auditada. Se qualquer passo falhar, nada é criado.
   */
  async approve(
    id: IdentityContext,
    intakeId: string,
  ): Promise<ApproveIntakeResponse> {
    const adminId = id.platformUserId!;
    return this.db.withPlatform(async (tx) => {
      const r = await this.lockForReview(tx, intakeId, ["submitted"]);
      const parsed = propertyIntakeDataSchema.safeParse(r.data);
      if (!parsed.success) {
        throw new BadRequestException({
          code: "VALIDATION",
          message: "A ficha tem pendências. Devolva ao síndico para correção.",
        });
      }
      const d: PropertyIntakeData = parsed.data;
      const cnpj = d.identification.cnpj.replace(/\D/g, "");
      const total = intakeTotalUnits(d.groups);
      const property = {
        kind: d.profile.kind,
        gated: d.profile.kind === "closed" ? true : d.profile.gated,
        houseStyle: d.profile.houseStyle ?? null,
        builtLots: d.profile.builtLots ?? null,
        internalStreets: d.profile.internalStreets ?? null,
        perimeterM: d.profile.perimeterM ?? null,
        association: d.profile.association ?? null,
        totalAreaM2: d.profile.totalAreaM2 ?? null,
        parkingSpots: d.profile.parkingSpots ?? null,
        elevators: d.profile.elevators ?? null,
        visitorSpots: d.profile.visitorSpots ?? null,
        accesses: d.profile.accesses ?? null,
        declaredUnits: d.profile.declaredUnits ?? null,
        structure: d.groups.map((g) => ({
          name: g.name || null,
          kind: g.kind,
          ...intakeGroupSummary(g),
          topFloorUnits: g.topFloorUnits ?? null,
          basementLevels: g.basementLevels ?? null,
          elevators: g.elevators ?? null,
        })),
        builtYear: d.identification.builtYear ?? null,
        builder: d.identification.builder ?? null,
        email: d.identification.email ?? null,
        phone: d.identification.phone ?? null,
        reference: d.address.reference ?? null,
        infrastructure: d.infrastructure,
        notes: d.profile.notes ?? null,
      };
      let tenantId: string;
      try {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO app.tenants (segment, subtype, legal_name, cnpj, status, contracted_units, address, created_by, trade_name, concierge, property, intake_id)
           VALUES ('condominium', $1, $2, $3, 'trial', $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [
            PROPERTY_KIND_TO_SUBTYPE[d.profile.kind],
            d.identification.legalName,
            cnpj,
            total,
            JSON.stringify({
              cep: d.address.cep.replace(/\D/g, ""),
              street: d.address.street,
              number: d.address.number,
              complement: d.address.complement,
              neighborhood: d.address.neighborhood,
              city: d.address.city,
              uf: d.address.uf,
            }),
            adminId,
            d.identification.tradeName && d.identification.tradeName.length >= 2
              ? d.identification.tradeName
              : null,
            d.profile.concierge,
            JSON.stringify(property),
            intakeId,
          ],
        );
        tenantId = rows[0]!.id;
      } catch (err) {
        if ((err as { code?: string }).code === "23505")
          throw new ConflictException({
            code: "CONFLICT",
            message: "Já existe um contratante com este CNPJ",
          });
        throw err;
      }

      let createdStructures = 0;
      let createdUnits = 0;
      for (const [order, g] of d.groups.entries()) {
        let structureId: string | null = null;
        if (g.kind !== "none") {
          const s = await tx.query<{ id: string }>(
            "INSERT INTO app.structures (tenant_id, kind, name, sort_order) VALUES ($1, $2, $3, $4) RETURNING id",
            [tenantId, g.kind, g.name, order],
          );
          structureId = s.rows[0]!.id;
          createdStructures++;
        }
        const u = await tx.query(
          `INSERT INTO app.units (tenant_id, structure_id, code, kind, floor)
           SELECT $1, $2, x.code, $3, x.floor FROM jsonb_to_recordset($4::jsonb) AS x(code text, floor smallint)
           ON CONFLICT DO NOTHING`,
          [
            tenantId,
            structureId,
            g.unitKind,
            JSON.stringify(intakeGroupUnits(g)),
          ],
        );
        createdUnits += u.rowCount ?? 0;
      }

      let createdAreas = 0;
      for (const a of d.amenities) {
        await tx.query(
          `INSERT INTO app.common_areas (tenant_id, kind, name, quantity, capacity, hours, bookable, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            tenantId,
            a.key,
            a.key === "other" ? a.name : (a.name ?? amenityLabel(a.key)),
            a.quantity,
            a.capacity ?? null,
            a.hours ?? null,
            a.bookable,
            a.notes ?? null,
          ],
        );
        createdAreas++;
      }

      const invite = await this.invitations.insertInvitation(tx, {
        tenantId,
        email: d.syndic.email,
        role: "syndic",
        invitedBy: adminId,
        mandateEnd: d.syndic.mandateEnd,
      });
      await tx.query(
        `UPDATE app.property_intakes SET status = 'approved', tenant_id = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1`,
        [intakeId, tenantId, adminId],
      );

      const after = {
        legalName: d.identification.legalName,
        cnpj,
        kind: d.profile.kind,
        units: createdUnits,
        structures: createdStructures,
        areas: createdAreas,
      };
      await this.audit.record(tx, this.platformActor(id), {
        action: "platform.intake.approve",
        resource: { type: "property_intake", id: intakeId },
        outcome: "success",
        diff: { after: { ...after, tenantId } },
      });
      await this.audit.record(tx, this.platformActor(id, tenantId), {
        action: "tenant.provision",
        resource: { type: "tenant", id: tenantId },
        outcome: "success",
        diff: { after: { ...after, intakeId } },
      });
      await this.audit.record(tx, this.platformActor(id, tenantId), {
        action: "invitation.create",
        resource: { type: "invitation", id: invite.id },
        outcome: "success",
        diff: {
          after: {
            email: d.syndic.email,
            role: "syndic",
            mandateEnd: d.syndic.mandateEnd,
          },
        },
      });
      return {
        tenantId,
        createdUnits,
        createdStructures,
        createdAreas,
        syndicInvite: invite,
      };
    });
  }

  // =================== Público (síndico, pelo link) ===================

  async view(token: string): Promise<IntakePublicView> {
    const h = this.hash(token);
    return this.publicTx(async (tx) => {
      const { rows } = await tx.query<{
        status: IntakeStatus;
        data: Record<string, unknown>;
        current_step: number;
        expires_at: Date;
        last_saved_at: Date | null;
        submitted_at: Date | null;
        review_note: string | null;
        contact_name: string | null;
      }>("SELECT * FROM app.intake_public_get($1)", [h]);
      const r = rows[0];
      if (!r) throw ERR.invalid();
      const files = await tx.query<FileRow>(
        "SELECT * FROM app.intake_public_files($1)",
        [h],
      );
      const expired = r.expires_at.getTime() <= Date.now();
      return {
        status: r.status,
        editable: (r.status === "open" || r.status === "returned") && !expired,
        expired,
        expiresAt: r.expires_at.toISOString(),
        contactName: r.contact_name,
        currentStep: r.current_step,
        data: draftOf(r.data),
        lastSavedAt: r.last_saved_at?.toISOString() ?? null,
        submittedAt: r.submitted_at?.toISOString() ?? null,
        reviewNote: r.review_note,
        files: files.rows.map(fileView),
        privacyVersion: PRIVACY_VERSION,
      };
    });
  }

  async saveDraft(
    token: string,
    b: IntakeDraftRequest,
    req: PublicReq,
  ): Promise<{ lastSavedAt: string }> {
    const h = this.hash(token);
    return this.publicTx(async (tx) => {
      const { rows } = await tx.query<{ id: string; last_saved_at: Date }>(
        "SELECT * FROM app.intake_public_save($1, $2, $3)",
        [h, JSON.stringify(b.data), b.step],
      );
      const r = rows[0]!;
      await this.audit.record(tx, this.publicActor(req), {
        action: "intake.draft.save",
        resource: { type: "property_intake", id: r.id },
        outcome: "success",
        diff: { after: { step: b.step, sections: Object.keys(b.data) } },
      });
      return { lastSavedAt: r.last_saved_at.toISOString() };
    });
  }

  async submit(
    token: string,
    data: PropertyIntakeData,
    req: PublicReq,
  ): Promise<{ submittedAt: string }> {
    const h = this.hash(token);
    return this.publicTx(async (tx) => {
      const { rows } = await tx.query<{ id: string; submitted_at: Date }>(
        "SELECT * FROM app.intake_public_submit($1, $2, $3, $4, $5)",
        [h, JSON.stringify(data), req.ip, req.userAgent, PRIVACY_VERSION],
      );
      const r = rows[0]!;
      await this.audit.record(tx, this.publicActor(req), {
        action: "intake.submit",
        resource: { type: "property_intake", id: r.id },
        outcome: "success",
        diff: {
          after: {
            legalName: data.identification.legalName,
            units: intakeTotalUnits(data.groups),
            privacyVersion: PRIVACY_VERSION,
          },
        },
      });
      return { submittedAt: r.submitted_at.toISOString() };
    });
  }

  async upload(
    token: string,
    kind: string,
    rawName: string,
    bytes: Buffer,
    req: PublicReq,
  ): Promise<IntakeFileView> {
    const h = this.hash(token);
    if (!(INTAKE_FILE_KINDS as readonly string[]).includes(kind))
      throw new BadRequestException({
        code: "VALIDATION",
        message: "Tipo de anexo inválido",
      });
    if (!Buffer.isBuffer(bytes) || bytes.length === 0)
      throw new BadRequestException({
        code: "VALIDATION",
        message: "Arquivo vazio",
      });
    if (bytes.length > INTAKE_MAX_FILE_BYTES)
      throw new PayloadTooLargeException({
        code: "VALIDATION",
        message: "Arquivo maior que 15 MB",
      });
    const mime = sniffIntakeMime(bytes.subarray(0, 16));
    if (!mime)
      throw new UnsupportedMediaTypeException({
        code: "VALIDATION",
        message: "Envie PDF, PNG, JPG ou WEBP",
      });
    if (kind === "photo" && mime === "application/pdf")
      throw new BadRequestException({
        code: "VALIDATION",
        message: "Fotos precisam ser imagens (PNG, JPG ou WEBP)",
      });

    // Confere o link antes de gravar o arquivo (evita lixo no disco com link inválido).
    const head = await this.publicTx((tx) =>
      tx.query<{ id: string; status: IntakeStatus; expires_at: Date }>(
        "SELECT id, status, expires_at FROM app.intake_public_get($1)",
        [h],
      ),
    );
    const intake = head.rows[0];
    if (!intake) throw ERR.invalid();
    if (intake.status !== "open" && intake.status !== "returned")
      throw ERR.locked();
    if (intake.expires_at.getTime() <= Date.now()) throw ERR.expired();

    const fileId = randomUUID();
    const key = `intakes/${intake.id}/${fileId}.${INTAKE_FILE_MIMES[mime]}`;
    const name = safeFileName(rawName);
    const digest = createHash("sha256").update(bytes).digest("hex");
    await this.storage.put(key, bytes);
    try {
      return await this.publicTx(async (tx) => {
        await tx.query(
          "SELECT app.intake_public_add_file($1, $2, $3, $4, $5, $6, $7, $8, $9)",
          [
            h,
            fileId,
            kind,
            name,
            mime,
            bytes.length,
            digest,
            key,
            INTAKE_MAX_FILES,
          ],
        );
        await this.audit.record(tx, this.publicActor(req), {
          action: "intake.file.add",
          resource: { type: "property_intake_file", id: fileId },
          outcome: "success",
          diff: {
            after: {
              intakeId: intake.id,
              kind,
              mime,
              sizeBytes: bytes.length,
              sha256: digest,
            },
          },
        });
        return {
          id: fileId,
          kind: kind as IntakeFileKind,
          name,
          mime,
          sizeBytes: bytes.length,
          uploadedAt: new Date().toISOString(),
        };
      });
    } catch (err) {
      await this.storage.discard(key).catch(() => undefined);
      throw err;
    }
  }

  async removeFile(
    token: string,
    fileId: string,
    req: PublicReq,
  ): Promise<void> {
    const h = this.hash(token);
    await this.publicTx(async (tx) => {
      const { rows } = await tx.query<{ intake_id: string }>(
        "SELECT app.intake_public_end_file($1, $2) AS intake_id",
        [h, fileId],
      );
      await this.audit.record(tx, this.publicActor(req), {
        action: "intake.file.end",
        resource: { type: "property_intake_file", id: fileId },
        outcome: "success",
        diff: {
          after: {
            intakeId: rows[0]!.intake_id,
            reason: "removido pelo síndico",
          },
        },
      });
    });
  }
}

function safeTotal(d: PropertyIntakeDraft): number {
  try {
    return Array.isArray(d.groups) ? intakeTotalUnits(d.groups) : 0;
  } catch {
    return 0;
  }
}
