import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@s3c/contracts';

export const NO_TENANT = 's3c:no-tenant';
export const REQUIRED_PERMISSION = 's3c:permission';

/** Rota autenticada que não exige condomínio selecionado nem MFA (ex.: GET /me para o seletor). */
export const NoTenant = () => SetMetadata(NO_TENANT, true);

/** Permissão de negócio exigida pela rota (tabela em @s3c/contracts/rbac). */
export const RequirePermission = (permission: Permission) => SetMetadata(REQUIRED_PERMISSION, permission);
