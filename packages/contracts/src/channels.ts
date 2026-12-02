import { z } from 'zod';
import type { NoticeChannel, NoticePriority } from './notices.js';

/**
 * Canais de entrega dos avisos (M03, fase 2): push, e-mail, WhatsApp e SMS além do mural.
 * Regras puras: quem recebe por qual canal, formato da mensagem e telefone. O mural nunca depende de nada disso.
 */

export const DELIVERY_CHANNELS = ['push', 'email', 'whatsapp', 'sms'] as const;
export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];
export const DELIVERY_CHANNEL_LABELS: Record<DeliveryChannel, string> = { push: 'Notificação no celular', email: 'E-mail', whatsapp: 'WhatsApp', sms: 'SMS' };

export const DELIVERY_STATUSES = ['queued', 'sent', 'failed', 'skipped'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = { queued: 'Na fila', sent: 'Enviado', failed: 'Falhou', skipped: 'Não enviado' };

export const SKIP_REASONS = ['no_contact', 'opted_out', 'no_consent', 'no_entitlement'] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];
export const SKIP_REASON_LABELS: Record<SkipReason, string> = {
  no_contact: 'Sem contato cadastrado',
  opted_out: 'Optou por não receber',
  no_consent: 'Ainda não autorizou este canal',
  no_entitlement: 'Canal não contratado',
};

/** Direito do contrato que libera cada canal pago. E-mail e push vêm no plano base. */
export const CHANNEL_ENTITLEMENT: Partial<Record<DeliveryChannel, string>> = { whatsapp: 'channel.whatsapp', sms: 'channel.sms' };
/** Quando a pessoa ainda não escolheu: e-mail e push valem; SMS e WhatsApp exigem autorização expressa (LGPD). */
export const DEFAULT_OPT_IN: Record<DeliveryChannel, boolean> = { email: true, push: true, sms: false, whatsapp: false };
export const MAX_DELIVERY_ATTEMPTS = 3;

export interface ChannelPrefs { email: boolean | null; push: boolean | null; sms: boolean | null; whatsapp: boolean | null }

export const channelPrefsSchema = z.object({ email: z.boolean(), push: z.boolean(), sms: z.boolean(), whatsapp: z.boolean() });

export interface ChannelPlanInput {
  channel: DeliveryChannel;
  priority: NoticePriority;
  /** E-mail, telefone normalizado ou 'sim' para push (assinatura ativa). */
  hasContact: boolean;
  prefs: ChannelPrefs;
  entitlements: readonly string[];
}
export type ChannelPlan = { send: true } | { send: false; reason: SkipReason };

/**
 * Decide se a pessoa recebe por este canal. Ordem: canal contratado, contato, escolha da pessoa.
 * Recusa explícita vale sempre. Aviso urgente alcança SMS e WhatsApp mesmo sem escolha prévia, nunca contra recusa.
 */
export function channelPlan(i: ChannelPlanInput): ChannelPlan {
  const need = CHANNEL_ENTITLEMENT[i.channel];
  if (need && !i.entitlements.includes(need)) return { send: false, reason: 'no_entitlement' };
  if (!i.hasContact) return { send: false, reason: 'no_contact' };
  const pref = i.prefs[i.channel];
  if (pref === false) return { send: false, reason: 'opted_out' };
  if (pref === true) return { send: true };
  if (DEFAULT_OPT_IN[i.channel] || i.priority === 'urgent') return { send: true };
  return { send: false, reason: 'no_consent' };
}

/** Telefone brasileiro para E.164 (+55DDDNÚMERO). Devolve null se não for celular ou fixo válido. */
export function normalizePhoneBR(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  d = d.replace(/^0+/, '');
  if (!/^[1-9][1-9](9\d{8}|[2-5]\d{7})$/.test(d)) return null;
  return `+55${d}`;
}

const stripMd = (s: string) =>
  s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, Math.max(0, n - 1)).trimEnd()}…`);

export interface ChannelMessage { subject?: string; text: string }

/** Texto por canal. O link leva ao aviso no sistema; nunca vai dado sensível. */
export function renderChannelMessage(channel: DeliveryChannel, n: { title: string; bodyMarkdown: string; priority: NoticePriority; url: string; condo: string }): ChannelMessage {
  const urgent = n.priority === 'urgent' ? 'URGENTE: ' : '';
  const plain = stripMd(n.bodyMarkdown);
  switch (channel) {
    case 'sms': {
      const tail = ` ${n.url}`;
      return { text: cut(`${urgent}${n.title}. ${plain}`, 160 - tail.length) + tail };
    }
    case 'push':
      return { subject: cut(`${urgent}${n.title}`, 60), text: cut(plain, 120) };
    case 'whatsapp':
      return { text: `*${cut(`${urgent}${n.title}`, 120)}*\n${n.condo}\n\n${cut(plain, 700)}\n\nVeja o aviso completo: ${n.url}` };
    case 'email':
      return { subject: cut(`${urgent}${n.title} — ${n.condo}`, 120), text: `${plain}\n\nVeja o aviso completo: ${n.url}\n\nVocê recebe este e-mail porque mora ou trabalha em ${n.condo}. Ajuste seus canais em ${n.url.replace(/\/avisos\/.*/, '/avisos/preferencias')}.` };
  }
}

export function isDeliveryChannel(c: NoticeChannel | string): c is DeliveryChannel {
  return (DELIVERY_CHANNELS as readonly string[]).includes(c);
}

export interface DeliverySummary {
  channel: DeliveryChannel;
  queued: number;
  sent: number;
  failed: number;
  skipped: number;
  reasons: Partial<Record<SkipReason, number>>;
}
