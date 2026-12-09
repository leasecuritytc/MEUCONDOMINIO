import { z } from 'zod';
import { EMAIL_RE } from './validators.js';

/**
 * Administração da plataforma (ADR-0022). Existe UM ÚNICO superadmin, que tem tudo.
 * Ele cria admins subordinados e escolhe o que cada um pode fazer (escopos).
 * Nunca delegáveis: auditoria, gestão de admins, dashboard, relatórios e documentação.
 * Admins subordinados não entram nos condomínios.
 */

export const PLATFORM_LEVELS = ['superadmin', 'admin'] as const;
export type PlatformLevel = (typeof PLATFORM_LEVELS)[number];

export const PLATFORM_SCOPES = ['tenants.read', 'tenants.provision', 'billing', 'commissions', 'incidents'] as const;
export type PlatformScope = (typeof PLATFORM_SCOPES)[number];
export const PLATFORM_SCOPE_LABELS: Record<PlatformScope, { title: string; description: string }> = {
  'tenants.read': { title: 'Ver contratantes', description: 'Lista de condomínios e empresas clientes, com situação e unidades.' },
  'tenants.provision': { title: 'Cadastrar contratantes', description: 'Cria o contratante em teste e envia o convite ao síndico.' },
  billing: { title: 'Receita e faturas', description: 'Catálogo, contratos, faturas da SECURITY3C, NFS-e e conta Asaas da plataforma.' },
  commissions: { title: 'Comissões de revenda', description: 'Revendedores, vínculos e repasses (repasse exige MFA recente).' },
  incidents: { title: 'Incidentes de segurança', description: 'Painel de incidentes em aberto em todos os condomínios.' },
};

/** O que só o superadmin faz, sem exceção. Exibido na tela de admins para deixar a regra clara. */
export const SUPERADMIN_ONLY = ['Auditoria', 'Admins da plataforma', 'Dashboard', 'Relatórios e documentação', 'Acesso aos condomínios'] as const;

/** Decide se o administrador logado pode usar uma área da plataforma. Sem escopo = só o superadmin. */
export function canPlatform(level: PlatformLevel | null | undefined, scopes: readonly string[], scope?: PlatformScope): boolean {
  if (level === 'superadmin') return true;
  if (level !== 'admin' || !scope) return false;
  return scopes.includes(scope);
}

const scopesSchema = z
  .array(z.enum(PLATFORM_SCOPES))
  .min(1, 'Escolha pelo menos um acesso')
  .transform((s) => [...new Set(s)].sort() as PlatformScope[]);

export const platformAdminInputSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .regex(EMAIL_RE, 'Informe um e-mail válido'),
  displayName: z.string().trim().min(3, 'Informe o nome (mín. 3 caracteres)').max(120),
  scopes: scopesSchema,
});
export type PlatformAdminInput = z.infer<typeof platformAdminInputSchema>;

export const platformAdminScopesSchema = z.object({ scopes: scopesSchema });
export const platformAdminRevokeSchema = z.object({ reason: z.string().trim().min(5, 'Informe o motivo (mín. 5 caracteres)').max(500) });

export interface PlatformAdminView {
  userId: string;
  displayName: string;
  email: string;
  level: PlatformLevel;
  scopes: PlatformScope[];
  grantedAt: string;
  grantedByName: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
}

/**
 * Resposta da criação. A senha provisória aparece UMA vez para o superadmin entregar pessoalmente;
 * no primeiro login o admin troca a senha e cadastra o autenticador. Nunca vai para log nem auditoria.
 */
export interface CreatePlatformAdminResponse {
  userId: string;
  /** Conta nova no Keycloak: senha provisória. Conta já existente: null (entra com a senha que já usa). */
  temporaryPassword: string | null;
}
