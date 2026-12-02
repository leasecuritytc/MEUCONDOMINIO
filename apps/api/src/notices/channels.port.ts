import { createHash } from 'node:crypto';
import type { ChannelMessage, DeliveryChannel } from '@s3c/contracts';

/**
 * Porta dos canais de entrega (push, e-mail, WhatsApp, SMS). Só envia: não lê caixa de entrada nem conversas.
 * Hoje só existe o adaptador simulado; os reais (SMTP/API de e-mail, WhatsApp Cloud API, SMS, Web Push)
 * entram atrás desta porta quando houver credenciais, sem mexer no resto.
 */
export interface ChannelPort {
  send(channel: DeliveryChannel, to: string, msg: ChannelMessage): Promise<{ providerId: string }>;
}

export class ChannelError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
  }
}

/** Simulado, sem rede e sem estado. Endereço que contém "falha" simula erro do provedor. */
export class MockChannels implements ChannelPort {
  readonly sent: { channel: DeliveryChannel; to: string; msg: ChannelMessage }[] = [];
  async send(channel: DeliveryChannel, to: string, msg: ChannelMessage) {
    if (to.includes('falha')) throw new ChannelError('Provedor indisponível (simulado)', true);
    this.sent.push({ channel, to, msg });
    return { providerId: `mock_${channel}_${createHash('sha256').update(`${to}|${msg.text}`).digest('hex').slice(0, 12)}` };
  }
}

/** Escolhe o adaptador pelo ambiente. `CHANNELS_MODE=mock` (padrão) nunca vale em produção. */
export function channelAdapter(): ChannelPort {
  const mode = process.env.CHANNELS_MODE ?? 'mock';
  if (mode === 'mock') {
    if (process.env.NODE_ENV === 'production') throw new ChannelError('Os canais simulados não existem em produção: configure os provedores reais');
    return shared;
  }
  throw new ChannelError(`Provedor “${mode}” ainda não configurado`);
}
const shared = new MockChannels();
export const mockChannels = shared;
