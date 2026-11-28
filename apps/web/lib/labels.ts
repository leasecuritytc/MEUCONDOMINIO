import type { Role } from '@s3c/contracts';

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: 'Superadmin',
  reseller_admin: 'Revendedor',
  org_admin: 'Administradora',
  syndic: 'Síndico(a)',
  sub_syndic: 'Subsíndico(a)',
  council: 'Conselho',
  manager: 'Gerente predial',
  concierge: 'Portaria',
  owner: 'Proprietário(a)',
  tenant_resident: 'Inquilino(a)',
  dependent: 'Dependente',
  service_provider: 'Prestador(a)',
};

export const rolesLabel = (roles: readonly Role[]) => roles.map((r) => ROLE_LABELS[r] ?? r).join(' · ');

/** Mensagens de erro do login (parâmetro ?erro=), sempre genéricas. */
export const LOGIN_ERRORS: Record<string, string> = {
  identificador: 'Informe um e-mail ou CPF válido.',
  cancelado: 'O login foi cancelado.',
  sessao: 'Sua tentativa de login expirou. Tente de novo.',
  idp: 'Não foi possível entrar agora. Tente de novo em instantes.',
};
