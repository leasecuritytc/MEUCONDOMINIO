import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import {
  INVITE_TTL_HOURS,
  PRIVACY_VERSION,
  TERMS_VERSION,
  canInviteRole,
  maskEmail,
  requiresMfa,
  type CreateInvitationRequest,
  type CreateInvitationResponse,
  type InvitationListItem,
  type InvitationPreview,
  type Role,
} from '@s3c/contracts';
import type pg from 'pg';
import { AuditService, type AuditActor } from '../audit/audit.service';
import { cpfHash, newInviteToken, sha256 } from '../common/crypto';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { KeycloakAdminService, KeycloakError } from '../identity/keycloak-admin.service';
import type { IdentityContext, RequestContext } from '../tenancy/request-context';

interface InviteRow {
  id: string;
  tenant_id: string;
  tenant_name: string;
  role: Role;
  email: string;
  unit_id: string | null;
  expires_at: Date;
  consumed_at: Date | null;
  revoked_at: Date | null;
  existing_subject: string | null;
}

const ERR = {
  invalid: () => new NotFoundException({ code: 'INVITE_INVALID', message: 'Convite inválido. Peça um novo convite à administração.' }),
  consumed: () => new GoneException({ code: 'INVITE_CONSUMED', message: 'Este convite já foi usado. Entre com seu e-mail e senha.' }),
  expired: () => new GoneException({ code: 'INVITE_EXPIRED', message: 'Este convite expirou. Peça um novo convite à administração.' }),
  emailInUse: () => new ConflictException({ code: 'EMAIL_IN_USE', message: 'Já existe uma conta com este e-mail ou CPF. Entre para aceitar o convite.' }),
};

/** Converte os erros S3xxx de app.accept_invitation. */
function mapDbError(err: unknown): never {
  const code = (err as { code?: string }).code;
  if (code === 'S3002') throw ERR.consumed();
  if (code === 'S3003') throw ERR.expired();
  if (code === 'S3004') throw ERR.emailInUse();
  if (code === 'S3001') throw ERR.invalid();
  throw err;
}

export interface AcceptNewInput {
  token: string;
  displayName: string;
  cpf?: string;
  password: string;
  termsVersion: string;
  privacyVersion: string;
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly kc: KeycloakAdminService,
  ) {}

  /** Grava o convite na transação recebida (do condomínio ou da plataforma). */
  async insertInvitation(
    tx: pg.PoolClient,
    input: { tenantId: string; email: string; role: Role; unitId?: string | null; invitedBy: string; mandateEnd?: string | null },
  ): Promise<CreateInvitationResponse> {
    const { token, hash } = newInviteToken();
    const { rows } = await tx.query<{ id: string; expires_at: Date }>(
      `INSERT INTO app.invitations (tenant_id, unit_id, role, email, token_hash, expires_at, invited_by, mandate_end)
       VALUES ($1, $2, $3, $4, $5, now() + make_interval(hours => $6), $7, $8) RETURNING id, expires_at`,
      [input.tenantId, input.unitId ?? null, input.role, input.email, hash, INVITE_TTL_HOURS, input.invitedBy, input.mandateEnd ?? null],
    );
    const row = rows[0]!;
    return { id: row.id, acceptUrl: `${config.appUrl()}/convite/${token}`, expiresAt: row.expires_at.toISOString() };
  }

  async create(ctx: RequestContext, body: CreateInvitationRequest): Promise<CreateInvitationResponse> {
    if (!canInviteRole(ctx.roles, body.role)) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Seu papel não permite convidar para esta função' });
    }
    return this.db.withTenant(ctx, async (tx) => {
      // Um convite pendente por e-mail e condomínio: o anterior é revogado.
      await tx.query(
        `UPDATE app.invitations SET revoked_at = now(), revoked_by = $2
         WHERE email = $1 AND consumed_at IS NULL AND revoked_at IS NULL`,
        [body.email, ctx.userId],
      );
      const created = await this.insertInvitation(tx, { tenantId: ctx.tenantId, email: body.email, role: body.role, unitId: body.unitId, invitedBy: ctx.userId });
      await this.audit.record(tx, ctx, {
        action: 'invitation.create',
        resource: { type: 'invitation', id: created.id },
        outcome: 'success',
        diff: { after: { email: body.email, role: body.role, unitId: body.unitId ?? null } },
      });
      return created;
    });
  }

  async list(ctx: RequestContext): Promise<InvitationListItem[]> {
    return this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        email: string;
        role: Role;
        expires_at: Date;
        created_at: Date;
        consumed_at: Date | null;
        revoked_at: Date | null;
      }>(`SELECT id, email, role, expires_at, created_at, consumed_at, revoked_at FROM app.invitations ORDER BY created_at DESC LIMIT 200`);
      const now = Date.now();
      return rows.map((r) => ({
        id: r.id,
        email: r.email,
        role: r.role,
        expiresAt: r.expires_at.toISOString(),
        createdAt: r.created_at.toISOString(),
        status: r.consumed_at ? 'accepted' : r.revoked_at ? 'revoked' : r.expires_at.getTime() <= now ? 'expired' : 'pending',
      }));
    });
  }

  async revoke(ctx: RequestContext, id: string): Promise<void> {
    await this.db.withTenant(ctx, async (tx) => {
      const { rows } = await tx.query<{ role: Role }>(
        `UPDATE app.invitations SET revoked_at = now(), revoked_by = $2
         WHERE id = $1 AND consumed_at IS NULL AND revoked_at IS NULL RETURNING role`,
        [id, ctx.userId],
      );
      if (!rows[0]) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Convite não encontrado ou já encerrado' });
      await this.audit.record(tx, ctx, { action: 'invitation.revoke', resource: { type: 'invitation', id }, outcome: 'success' });
    });
  }

  private async load(token: string): Promise<InviteRow> {
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) throw ERR.invalid();
    const { rows } = await this.db.queryWithoutTenant<InviteRow>('SELECT * FROM app.invitation_by_token($1)', [sha256(token)]);
    const inv = rows[0];
    if (!inv || inv.revoked_at) throw ERR.invalid();
    if (inv.consumed_at) throw ERR.consumed();
    if (inv.expires_at.getTime() <= Date.now()) throw ERR.expired();
    return inv;
  }

  async preview(token: string): Promise<InvitationPreview> {
    const inv = await this.load(token);
    return {
      tenantName: inv.tenant_name,
      role: inv.role,
      emailMasked: maskEmail(inv.email),
      expiresAt: inv.expires_at.toISOString(),
      existingAccount: Boolean(inv.existing_subject),
      mfaRequired: requiresMfa([inv.role]),
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
    };
  }

  private checkVersions(v: { termsVersion: string; privacyVersion: string }) {
    if (v.termsVersion !== TERMS_VERSION || v.privacyVersion !== PRIVACY_VERSION) {
      throw new BadRequestException({ code: 'VALIDATION', message: 'Os termos foram atualizados. Recarregue a página.' });
    }
  }

  /** Consome o convite, grava os aceites e a auditoria na mesma transação do condomínio. */
  private async consume(inv: InviteRow, token: string, subject: string, displayName: string, cpfHashValue: string | null, req: { ip: string; userAgent: string; sessionId: string | null }) {
    return this.db.withTenant({ tenantId: inv.tenant_id, userId: '' }, async (tx) => {
      let accepted: { user_id: string; tenant_id: string; role: Role };
      try {
        const r = await tx.query<{ user_id: string; tenant_id: string; role: Role }>('SELECT * FROM app.accept_invitation($1, $2, $3, $4, $5)', [
          sha256(token),
          subject,
          inv.email,
          displayName,
          cpfHashValue,
        ]);
        accepted = r.rows[0]!;
      } catch (err) {
        mapDbError(err);
      }
      await tx.query("SELECT set_config('app.user_id', $1, true)", [accepted.user_id]);
      await tx.query(
        `INSERT INTO app.consents (tenant_id, user_id, document, version, ip, user_agent)
         VALUES ($1, $2, 'terms', $3, nullif($5, '')::inet, $6), ($1, $2, 'privacy', $4, nullif($5, '')::inet, $6)`,
        [inv.tenant_id, accepted.user_id, TERMS_VERSION, PRIVACY_VERSION, req.ip, req.userAgent],
      );
      const actor: AuditActor = { tenantId: inv.tenant_id, userId: accepted.user_id, roles: [accepted.role], ...req };
      await this.audit.record(tx, actor, {
        action: 'invitation.accept',
        resource: { type: 'invitation', id: inv.id },
        outcome: 'success',
        diff: { after: { role: accepted.role, termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION } },
      });
      return accepted;
    });
  }

  /** Primeiro acesso: cria a conta no Keycloak e o vínculo. Se o banco falhar, a conta é desfeita. */
  async acceptNew(input: AcceptNewInput, req: { ip: string; userAgent: string }): Promise<{ mfaRequired: boolean }> {
    this.checkVersions(input);
    const inv = await this.load(input.token);
    if (inv.existing_subject) throw ERR.emailInUse();

    const cpfDigits = input.cpf ? input.cpf.replace(/\D/g, '') : '';
    if ((await this.kc.findUserId({ email: inv.email })) || (cpfDigits && (await this.kc.findUserId({ username: cpfDigits })))) {
      throw ERR.emailInUse();
    }

    const mfaRequired = requiresMfa([inv.role]);
    let subject: string;
    try {
      subject = await this.kc.createUser({
        username: cpfDigits || inv.email,
        email: inv.email,
        displayName: input.displayName,
        password: input.password,
        requireTotp: mfaRequired,
      });
    } catch (err) {
      if (err instanceof KeycloakError && err.status === 400 && /password/i.test(err.detail)) {
        throw new BadRequestException({
          code: 'VALIDATION',
          message: 'A senha não atende à política de segurança',
          fields: { password: 'Use pelo menos 10 caracteres, diferente do seu e-mail e do seu CPF' },
        });
      }
      if (err instanceof KeycloakError && err.status === 409) throw ERR.emailInUse();
      throw err;
    }

    try {
      await this.consume(inv, input.token, subject, input.displayName, cpfDigits ? cpfHash(cpfDigits) : null, { ...req, sessionId: null });
    } catch (err) {
      await this.kc.deleteUser(subject).catch(() => undefined);
      throw err;
    }
    return { mfaRequired };
  }

  /** Quem já tem conta: aceita logado; o e-mail do convite precisa ser o da conta. */
  async acceptExisting(id: IdentityContext, token: string, versions: { termsVersion: string; privacyVersion: string }): Promise<{ tenantId: string }> {
    this.checkVersions(versions);
    const inv = await this.load(token);
    if (inv.existing_subject !== id.subject) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Este convite foi enviado para outro e-mail. Entre com a conta convidada.' });
    }
    const profile = await this.db.queryWithoutTenant<{ display_name: string }>('SELECT display_name FROM app.identity_profile($1)', [id.subject]);
    const accepted = await this.consume(inv, token, id.subject, profile.rows[0]?.display_name ?? inv.email, null, id);
    return { tenantId: accepted.tenant_id };
  }
}
