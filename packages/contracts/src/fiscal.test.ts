import { describe, expect, it } from 'vitest';
import { commissionAmount, computeIss, MAX_PAYOUT_CENTS, MIN_PAYOUT_CENTS, payoutPlan, resellerInputSchema, validPixKey } from './fiscal';

describe('ISS e comissão em centavos inteiros', () => {
  it('ISS de 5% sobre R$ 199,90', () => expect(computeIss(19990, 500)).toBe(1000)); // 999,5 → 1000
  it('comissão de 10% sobre R$ 349,00', () => expect(commissionAmount(34900, 1000)).toBe(3490));
  it('arredonda a meio para cima e nunca usa float', () => {
    expect(commissionAmount(1, 5000)).toBe(1);
    expect(commissionAmount(3, 1500)).toBe(0); // 0,45
    expect(commissionAmount(10, 1500)).toBe(2); // 1,5 → 2
    expect(Number.isInteger(commissionAmount(123457, 733))).toBe(true);
  });
});

describe('plano de repasse', () => {
  it('abaixo do mínimo não repassa', () => expect(payoutPlan([{ id: 'a', amountCents: MIN_PAYOUT_CENTS - 1 }]).ok).toBe(false));
  it('soma exata dos acumulados', () => {
    const p = payoutPlan([{ id: 'a', amountCents: 3000 }, { id: 'b', amountCents: 2500 }]);
    expect(p).toMatchObject({ ok: true, totalCents: 5500, ids: ['a', 'b'] });
  });
  it('respeita o teto e deixa o resto para o próximo', () => {
    const p = payoutPlan([{ id: 'a', amountCents: MAX_PAYOUT_CENTS - 100 }, { id: 'b', amountCents: 500 }, { id: 'c', amountCents: 10 }]);
    expect(p.ids).toEqual(['a']);
    expect(p.totalCents).toBe(MAX_PAYOUT_CENTS - 100);
  });
});

describe('cadastro do revendedor', () => {
  const ok = { name: 'Parceiro Alfa', document: '111.444.777-35', defaultCommissionBp: 1000, pixKeyType: 'email', pixKey: 'pix@parceiro.com.br' };
  it('aceita CPF e Pix por e-mail', () => expect(resellerInputSchema.safeParse(ok).success).toBe(true));
  it('recusa documento inválido', () => expect(resellerInputSchema.safeParse({ ...ok, document: '123' }).success).toBe(false));
  it('recusa comissão acima de 50% ou zero', () => {
    expect(resellerInputSchema.safeParse({ ...ok, defaultCommissionBp: 5001 }).success).toBe(false);
    expect(resellerInputSchema.safeParse({ ...ok, defaultCommissionBp: 0 }).success).toBe(false);
  });
  it('valida a chave Pix pelo tipo', () => {
    expect(validPixKey('cpf', '111.444.777-35')).toBe(true);
    expect(validPixKey('cpf', '111.444.777-36')).toBe(false);
    expect(validPixKey('random', '123e4567-e89b-12d3-a456-426614174000')).toBe(true);
    expect(validPixKey('email', 'nao-e-email')).toBe(false);
    expect(validPixKey('phone', '(11) 98888-7777')).toBe(true);
  });
});

import { nfseEligible } from './fiscal';
describe('elegibilidade da NFS-e', () => {
  const base = { status: 'paid', nfseStatus: 'pending', attempts: 0, emitOn: 'payment' as const };
  it('no pagamento: só fatura paga', () => {
    expect(nfseEligible(base)).toBe(true);
    expect(nfseEligible({ ...base, status: 'issued' })).toBe(false);
  });
  it('na emissão: fatura emitida já vale; cancelada nunca', () => {
    expect(nfseEligible({ ...base, status: 'issued', emitOn: 'issue' })).toBe(true);
    expect(nfseEligible({ ...base, status: 'cancelled', emitOn: 'issue' })).toBe(false);
  });
  it('não reemite nota autorizada; limite de 3 tentativas, exceto reenvio manual', () => {
    expect(nfseEligible({ ...base, nfseStatus: 'authorized' }, true)).toBe(false);
    expect(nfseEligible({ ...base, nfseStatus: 'error', attempts: 3 })).toBe(false);
    expect(nfseEligible({ ...base, nfseStatus: 'error', attempts: 3 }, true)).toBe(true);
  });
});
