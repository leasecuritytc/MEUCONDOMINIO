import { describe, expect, it } from 'vitest';
import { channelPlan, normalizePhoneBR, renderChannelMessage, type ChannelPrefs } from './channels.js';

const none: ChannelPrefs = { email: null, push: null, sms: null, whatsapp: null };
const base = { hasContact: true, prefs: none, entitlements: ['channel.whatsapp', 'channel.sms'], priority: 'normal' as const };

describe('channelPlan', () => {
  it('e-mail e push valem por padrão; SMS e WhatsApp exigem autorização expressa', () => {
    expect(channelPlan({ ...base, channel: 'email' })).toEqual({ send: true });
    expect(channelPlan({ ...base, channel: 'push' })).toEqual({ send: true });
    expect(channelPlan({ ...base, channel: 'sms' })).toEqual({ send: false, reason: 'no_consent' });
    expect(channelPlan({ ...base, channel: 'whatsapp', prefs: { ...none, whatsapp: true } })).toEqual({ send: true });
  });
  it('recusa explícita vale sempre, inclusive em aviso urgente', () => {
    expect(channelPlan({ ...base, channel: 'email', prefs: { ...none, email: false } })).toEqual({ send: false, reason: 'opted_out' });
    expect(channelPlan({ ...base, channel: 'sms', priority: 'urgent', prefs: { ...none, sms: false } })).toEqual({ send: false, reason: 'opted_out' });
  });
  it('aviso urgente alcança SMS sem escolha prévia', () => {
    expect(channelPlan({ ...base, channel: 'sms', priority: 'urgent' })).toEqual({ send: true });
  });
  it('canal não contratado e falta de contato impedem o envio', () => {
    expect(channelPlan({ ...base, channel: 'whatsapp', entitlements: [], prefs: { ...none, whatsapp: true } })).toEqual({ send: false, reason: 'no_entitlement' });
    expect(channelPlan({ ...base, channel: 'email', hasContact: false })).toEqual({ send: false, reason: 'no_contact' });
    expect(channelPlan({ ...base, channel: 'email', entitlements: [] })).toEqual({ send: true });
  });
});

describe('normalizePhoneBR', () => {
  it('aceita celular e fixo com ou sem máscara e DDI', () => {
    expect(normalizePhoneBR('(11) 98765-4321')).toBe('+5511987654321');
    expect(normalizePhoneBR('+55 11 3456-7890')).toBe('+551134567890');
    expect(normalizePhoneBR('011987654321')).toBe('+5511987654321');
  });
  it('recusa números inválidos', () => {
    expect(normalizePhoneBR('12345')).toBeNull();
    expect(normalizePhoneBR('(00) 98765-4321')).toBeNull();
    expect(normalizePhoneBR('(11) 88765-4321')).toBeNull();
    expect(normalizePhoneBR(null)).toBeNull();
  });
});

describe('renderChannelMessage', () => {
  const n = { title: 'Água cortada amanhã', bodyMarkdown: '## Atenção\n**Sem água** das 9h às 12h. [Detalhes](http://x) `ok`', priority: 'urgent' as const, url: 'https://app.exemplo/avisos/abc', condo: 'Edifício Horizonte' };
  it('SMS cabe em 160 caracteres e leva o link', () => {
    const m = renderChannelMessage('sms', { ...n, bodyMarkdown: 'x '.repeat(400) });
    expect(m.text.length).toBeLessThanOrEqual(160);
    expect(m.text.endsWith(n.url)).toBe(true);
    expect(m.text.startsWith('URGENTE: ')).toBe(true);
  });
  it('remove Markdown e HTML do texto', () => {
    const m = renderChannelMessage('push', n);
    expect(m.text).not.toMatch(/[#*`\[\]]/);
    expect(m.subject?.length).toBeLessThanOrEqual(60);
  });
  it('e-mail e WhatsApp trazem o link e o condomínio', () => {
    expect(renderChannelMessage('email', n).text).toContain('/avisos/preferencias');
    expect(renderChannelMessage('whatsapp', n).text).toContain(n.url);
    expect(renderChannelMessage('whatsapp', n).text).toContain('Edifício Horizonte');
  });
});
