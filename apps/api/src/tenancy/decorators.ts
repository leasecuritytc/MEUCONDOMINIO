import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@s3c/contracts';

export const NO_TENANT = 's3c:no-tenant';
export const REQUIRED_PERMISSION = 's3c:permission';
export const PLATFORM_ADMIN = 's3c:platform-admin';

/** Rota autenticada que não exige condomínio selecionado nem MFA (ex.: GET /me para o seletor). */
export const NoTenant = () => SetMetadata(NO_TENANT, true);

/** Permissão de negócio exigida pela rota (tabela em @s3c/contracts/rbac). */
export const RequirePermission = (permission: Permission) => SetMetadata(REQUIRED_PERMISSION, permission);

/** Rota exclusiva do superadmin: sem condomínio, exige superadmin ativo e MFA (aal2). */
export const PlatformAdmin = () => SetMetadata(PLATFORM_ADMIN, true);

export const FRESH_MFA = 's3c:fresh-mfa';
/** Operação que move dinheiro ou muda destino de pagamento: exige MFA confirmado nos últimos 5 minutos (step-up). Só em rotas @PlatformAdmin. */
export const FreshMfa = () => SetMetadata(FRESH_MFA, true);
