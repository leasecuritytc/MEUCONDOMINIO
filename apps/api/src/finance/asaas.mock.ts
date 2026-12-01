import { createHash } from 'node:crypto';
import { AsaasError, type AsaasCustomerInput, type AsaasPaymentInput, type AsaasPaymentResult, type AsaasPort } from './asaas.port';

const h = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

/**
 * Asaas simulado (modo "mock"): sem rede e sem estado. Os ids saem do externalReference, então
 * reenviar a mesma cobrança devolve a mesma (idempotente). Chave de teste: "mock_<CNPJ de 14 dígitos>".
 * Chave que contém "falha" simula erro do provedor.
 */
export class MockAsaas implements AsaasPort {
  constructor(private readonly apiKey: string) {}

  async validate() {
    const m = /^mock_(\d{14})$/.exec(this.apiKey);
    if (!m) throw new AsaasError('Chave de teste inválida. Use mock_ seguido do CNPJ do condomínio (14 dígitos).');
    return { cnpj: m[1]! };
  }
  async registerWebhook() {}
  async ensureCustomer(i: AsaasCustomerInput) {
    return { id: `cus_mock_${h(i.cpfCnpj)}` };
  }
  async createPayment(i: AsaasPaymentInput): Promise<AsaasPaymentResult> {
    if (this.apiKey.includes('falha')) throw new AsaasError('Provedor indisponível (simulado)', true);
    const id = `pay_mock_${h(i.externalReference)}`;
    return {
      id,
      invoiceUrl: `https://sandbox.invalid/i/${id}`,
      boletoUrl: `https://sandbox.invalid/b/${id}.pdf`,
      barcodeLine: `00190.00009 ${h(id).slice(0, 5)}.${h(id).slice(5, 10)} 00000.000000 1 00000000000000`,
      pixPayload: `00020126MOCK${id}`,
    };
  }
  async cancelPayment() {}
  async receiveInCash() {}
}
