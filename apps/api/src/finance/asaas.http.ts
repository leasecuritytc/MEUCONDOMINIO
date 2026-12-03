import { AsaasError, centsToReais, type AsaasCustomerInput, type AsaasPaymentInput, type AsaasPaymentResult, type AsaasPort } from './asaas.port';

const BASE = { sandbox: 'https://api-sandbox.asaas.com/v3', production: 'https://api.asaas.com/v3' } as const;

/**
 * Cliente HTTP do Asaas v3 (conta do condomínio). Ainda NÃO homologado contra o sandbox real:
 * depende da chave do usuário. A chave só trafega no cabeçalho access_token; nunca em log ou erro.
 */
export class HttpAsaas implements AsaasPort {
  private readonly base: string;
  constructor(mode: 'sandbox' | 'production', private readonly apiKey: string) {
    this.base = BASE[mode];
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, {
        method,
        headers: { 'content-type': 'application/json', access_token: this.apiKey, 'user-agent': 's3c-condo' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new AsaasError('Não foi possível falar com o Asaas', true);
    }
    if (res.status === 401) throw new AsaasError('O Asaas recusou a chave de API');
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { errors?: { description?: string }[] } | null;
      const msg = j?.errors?.[0]?.description?.slice(0, 200) ?? `Erro ${res.status} do Asaas`;
      throw new AsaasError(msg, res.status === 429 || res.status >= 500);
    }
    return (await res.json()) as T;
  }

  async validate() {
    const r = await this.call<{ cpfCnpj?: string }>('GET', '/myAccount/commercialInfo');
    const cnpj = (r.cpfCnpj ?? '').replace(/\D/g, '');
    if (cnpj.length !== 14) throw new AsaasError('A conta do Asaas não é de pessoa jurídica (CNPJ)');
    return { cnpj };
  }

  async registerWebhook(url: string, authToken: string) {
    await this.call('POST', '/webhooks', {
      name: 'MEUCONDOMINIO',
      url,
      email: null,
      enabled: true,
      interrupted: false,
      apiVersion: 3,
      authToken,
      sendType: 'SEQUENTIALLY',
      events: ['PAYMENT_CREATED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_REFUNDED'],
    });
  }

  async ensureCustomer(i: AsaasCustomerInput) {
    const found = await this.call<{ data: { id: string }[] }>('GET', `/customers?externalReference=${encodeURIComponent(i.externalReference)}&limit=1`);
    if (found.data[0]) return { id: found.data[0].id };
    const c = await this.call<{ id: string }>('POST', '/customers', { name: i.name, cpfCnpj: i.cpfCnpj, email: i.email ?? undefined, externalReference: i.externalReference, notificationDisabled: false });
    return { id: c.id };
  }

  async createPayment(i: AsaasPaymentInput): Promise<AsaasPaymentResult> {
    // Idempotência: o externalReference é único; se já existe, devolve a mesma cobrança.
    const found = await this.call<{ data: { id: string; invoiceUrl?: string; bankSlipUrl?: string }[] }>('GET', `/payments?externalReference=${encodeURIComponent(i.externalReference)}&limit=1`);
    const p =
      found.data[0] ??
      (await this.call<{ id: string; invoiceUrl?: string; bankSlipUrl?: string }>('POST', '/payments', {
        customer: i.customerId,
        billingType: 'BOLETO',
        value: Number(centsToReais(i.valueCents)),
        dueDate: i.dueDate,
        description: i.description,
        externalReference: i.externalReference,
        fine: i.fineBp ? { value: i.fineBp / 100 } : undefined,
        interest: i.interestBp ? { value: i.interestBp / 100 } : undefined,
        discount: i.discountBp ? { value: i.discountBp / 100, dueDateLimitDays: i.discountDays, type: 'PERCENTAGE' } : undefined,
      }));
    const [line, pix] = await Promise.all([
      this.call<{ identificationField?: string }>('GET', `/payments/${p.id}/identificationField`).catch(() => ({}) as { identificationField?: string }),
      this.call<{ payload?: string }>('GET', `/payments/${p.id}/pixQrCode`).catch(() => ({}) as { payload?: string }),
    ]);
    return { id: p.id, invoiceUrl: p.invoiceUrl ?? null, boletoUrl: p.bankSlipUrl ?? null, barcodeLine: line.identificationField ?? null, pixPayload: pix.payload ?? null };
  }

  async cancelPayment(id: string) {
    await this.call('DELETE', `/payments/${encodeURIComponent(id)}`);
  }

  async receiveInCash(id: string, paidAt: string, valueCents: number) {
    await this.call('POST', `/payments/${encodeURIComponent(id)}/receiveInCash`, { paymentDate: paidAt, value: Number(centsToReais(valueCents)), notifyCustomer: false });
  }
}
