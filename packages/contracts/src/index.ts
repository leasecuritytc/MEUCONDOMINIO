import { z } from 'zod';

// Mensagens padrão do Zod em português do Brasil (front e back).
z.config(z.locales.ptBR());

// Nota: o módulo de auditoria usa node:crypto e é exportado em "@s3c/contracts/audit" (somente servidor).
export * from './validators.js';
export * from './money.js';
export * from './domain.js';
export * from './auth.js';
export * from './rbac.js';
export * from './invitations.js';
export * from './registry.js';
export * from './import.js';
export * from './staff.js';
export * from './household.js';
export * from './notices.js';
export * from './tickets.js';
export * from './finance.js';
export * from './maintenance.js';
export * from './billing.js';
export * from './lgpd.js';
export * from './datetime.js';
export * from './channels.js';
export * from './incidents.js';
export * from './fiscal.js';
export * from './intake.js';
export * from './residents.js';
export * from './platform.js';
export * from './reports.js';
export * from './media.js';
export * from './branding.js';
