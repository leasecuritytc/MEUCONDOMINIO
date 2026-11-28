/** Filas do sistema. Cada módulo do PRD publica nelas pelo outbox da API. */
export const QUEUES = {
  notifications: 'notifications', // M03: push, e-mail, WhatsApp, SMS
  asaasWebhooks: 'asaas-webhooks', // M05/M13: processamento assíncrono de webhooks
  billing: 'billing', // M05 emissão em lote, M13 fechamento mensal
  retention: 'retention', // M14: expurgo por política de retenção
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];
