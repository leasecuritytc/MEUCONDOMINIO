import { describe, expect, it } from 'vitest';
import { ASAAS_FORBIDDEN, ASAAS_PORT_METHODS, centsToReais, type AsaasPort } from './asaas.port';
import { HttpAsaas } from './asaas.http';
import { MockAsaas } from './asaas.mock';

describe('porta do Asaas (invariante 4)', () => {
  it('não tem transferência, saque nem conta bancária', () => {
    for (const m of ASAAS_PORT_METHODS) expect(ASAAS_FORBIDDEN.test(m), m).toBe(false);
    for (const impl of [MockAsaas.prototype, HttpAsaas.prototype]) {
      const own = Object.getOwnPropertyNames(impl).filter((n) => n !== 'constructor' && !n.startsWith('call'));
      for (const n of own) {
        expect(ASAAS_PORT_METHODS as readonly string[], `${impl.constructor.name}.${n}`).toContain(n);
        expect(ASAAS_FORBIDDEN.test(n), n).toBe(false);
      }
    }
  });
  it('centavos para reais sem float', () => {
    expect([5, 100, 12345, 100_001].map(centsToReais)).toEqual(['0.05', '1.00', '123.45', '1000.01']);
  });
});

describe('MockAsaas', () => {
  const api: AsaasPort = new MockAsaas('mock_12345678000195');
  const input = { customerId: 'c', valueCents: 1000, dueDate: '2026-12-10', description: 'x', externalReference: 'period:1:unit:2', fineBp: 200, interestBp: 100, discountBp: 0, discountDays: 0 };
  it('valida a chave de teste e devolve o CNPJ', async () => {
    expect(await api.validate()).toEqual({ cnpj: '12345678000195' });
    await expect(new MockAsaas('abc').validate()).rejects.toThrow(/mock_/);
  });
  it('idempotente: mesma referência, mesma cobrança', async () => {
    expect((await api.createPayment(input)).id).toBe((await api.createPayment(input)).id);
    expect((await api.createPayment({ ...input, externalReference: 'outra' })).id).not.toBe((await api.createPayment(input)).id);
  });
  it('simula falha do provedor', async () => {
    await expect(new MockAsaas('mock_falha').createPayment(input)).rejects.toMatchObject({ retryable: true });
  });
});
