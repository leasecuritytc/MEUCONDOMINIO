/**
 * Porta do Asaas (conta DO CONDOMÍNIO). Só existe o que a cobrança precisa.
 * Invariante 4: não há transferência, saque nem alteração de conta bancária — e um teste garante isso.
 */
export interface AsaasCustomerInput {
  name: string;
  cpfCnpj: string;
  email?: string | null;
  externalReference: string;
}
export interface AsaasPaymentInput {
  customerId: string;
  valueCents: number;
  dueDate: string;
  description: string;
  /** Chave de idempotência: reenviar a mesma não cria segunda cobrança. */
  externalReference: string;
  fineBp: number;
  interestBp: number;
  discountBp: number;
  discountDays: number;
}
export interface AsaasPaymentResult {
  id: string;
  invoiceUrl: string | null;
  boletoUrl: string | null;
  barcodeLine: string | null;
  pixPayload: string | null;
}

export interface AsaasPort {
  /** Confere a chave e devolve o CNPJ dono da conta (precisa ser o do condomínio). */
  validate(): Promise<{ cnpj: string }>;
  registerWebhook(url: string, authToken: string): Promise<void>;
  ensureCustomer(input: AsaasCustomerInput): Promise<{ id: string }>;
  createPayment(input: AsaasPaymentInput): Promise<AsaasPaymentResult>;
  cancelPayment(paymentId: string): Promise<void>;
  /** Baixa manual (pagamento por fora): marca como recebida em dinheiro na conta. */
  receiveInCash(paymentId: string, paidAt: string, valueCents: number): Promise<void>;
}

/** Lista fechada de operações. Qualquer outra (transferência, saque, conta bancária) é proibida. */
export const ASAAS_PORT_METHODS = ['validate', 'registerWebhook', 'ensureCustomer', 'createPayment', 'cancelPayment', 'receiveInCash'] as const;
export const ASAAS_FORBIDDEN = /transfer|withdraw|saque|bank|account|pix(key|out)?$/i;

export class AsaasError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
  }
}

/** centavos → "123.45" sem passar por float. */
export const centsToReais = (c: number): string => `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, '0')}`;
export const reaisToCents = (v: number): number => Math.round(v * 100);
