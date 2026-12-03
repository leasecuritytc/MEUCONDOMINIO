import { createHash } from 'node:crypto';

/**
 * Portas fiscais e de repasse da conta SECURITY3C. Separadas do AsaasPort de propósito: o adaptador
 * do condomínio não tem transferência nem saque (invariante 4); o repasse só existe aqui, na conta da plataforma.
 */
export class FiscalError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
  }
}

const h = (s: string) => createHash('sha256').update(s).digest('hex');

// ---------- NFS-e ----------

export interface NfseInput { reference: string; takerName: string; takerCnpj: string; valueCents: number; serviceCode: string; issRateBp: number; description: string }
export interface NfseResult { number: string; verification: string; pdfUrl: string }
export interface NfsePort {
  emit(i: NfseInput): Promise<NfseResult>;
  cancel(number: string, reason: string): Promise<void>;
}

/** NFS-e simulada: o número sai da referência da fatura, então emitir de novo devolve a mesma nota (idempotente). Tomador com "falha" no nome simula erro. */
export class MockNfse implements NfsePort {
  async emit(i: NfseInput): Promise<NfseResult> {
    if (/falha/i.test(i.takerName)) throw new FiscalError('Prefeitura indisponível (simulado)', true);
    const d = h(i.reference);
    const number = `${new Date().getUTCFullYear()}${String(parseInt(d.slice(0, 7), 16) % 1_000_000).padStart(6, '0')}`;
    return { number, verification: d.slice(8, 16).toUpperCase(), pdfUrl: `https://sandbox.invalid/nfse/${number}.pdf` };
  }
  async cancel(): Promise<void> {}
}

export function nfseAdapter(): NfsePort {
  const mode = process.env.NFSE_MODE ?? 'mock';
  if (mode === 'mock') {
    if (process.env.NODE_ENV === 'production') throw new FiscalError('NFS-e simulada não vale em produção');
    return new MockNfse();
  }
  throw new FiscalError('Emissão real de NFS-e ainda não configurada: homologar com a prefeitura ou o Asaas na implantação');
}

// ---------- Repasse Pix ----------

export interface PayoutInput { idempotencyKey: string; valueCents: number; pixKeyType: string; pixKey: string; description: string }
export interface PayoutPort {
  transferPix(i: PayoutInput): Promise<{ id: string }>;
}

/** Repasse simulado: a chave de idempotência define o id; chave Pix com "falha" simula erro do provedor. */
export class MockPayout implements PayoutPort {
  async transferPix(i: PayoutInput): Promise<{ id: string }> {
    if (/falha/i.test(i.pixKey)) throw new FiscalError('Provedor recusou o repasse (simulado)', true);
    return { id: `tr_mock_${h(i.idempotencyKey).slice(0, 16)}` };
  }
}

export function payoutAdapter(): PayoutPort {
  const mode = process.env.PAYOUT_MODE ?? 'mock';
  if (mode === 'mock') {
    if (process.env.NODE_ENV === 'production') throw new FiscalError('Repasse simulado não vale em produção');
    return new MockPayout();
  }
  throw new FiscalError('Repasse real ainda não configurado: homologar com a conta Asaas da SECURITY3C na implantação');
}
