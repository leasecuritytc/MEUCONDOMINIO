'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { DEFAULT_OPT_IN, DELIVERY_CHANNELS, DELIVERY_CHANNEL_LABELS, type ChannelPrefs, type DeliveryChannel } from '@s3c/contracts';
import { Alert, Checkbox, buttonPrimary, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

interface Props {
  prefs: ChannelPrefs;
  has: Record<DeliveryChannel, boolean>;
  available: Record<DeliveryChannel, boolean>;
  /** Ambiente de teste: registra uma assinatura de push simulada. */
  mockPush: boolean;
}

/** Canais pelos quais a pessoa aceita ser avisada. SMS e WhatsApp só com autorização expressa. */
export function PrefsForm({ prefs, has, available, mockPush }: Props) {
  const router = useRouter();
  const [state, setState] = useState<Record<DeliveryChannel, boolean>>({
    email: prefs.email ?? DEFAULT_OPT_IN.email,
    push: prefs.push ?? DEFAULT_OPT_IN.push,
    sms: prefs.sms ?? DEFAULT_OPT_IN.sms,
    whatsapp: prefs.whatsapp ?? DEFAULT_OPT_IN.whatsapp,
  });
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await bff('POST', 'notices/preferences', state);
    setMsg(r.ok ? { kind: 'success', text: 'Preferências salvas.' } : { kind: 'error', text: r.error.message });
    if (r.ok) router.refresh();
  }
  async function enablePush() {
    let endpoint = '';
    if (mockPush) endpoint = `mock://push/${crypto.randomUUID()}`;
    else if ('serviceWorker' in navigator && 'PushManager' in window && process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) {
      setMsg({ kind: 'error', text: 'Este navegador ainda não está configurado para notificações.' });
      return;
    } else {
      setMsg({ kind: 'error', text: 'Notificações no celular ainda não estão disponíveis neste ambiente.' });
      return;
    }
    const r = await bff('POST', 'notices/push-subscription', { endpoint });
    setMsg(r.ok ? { kind: 'success', text: 'Notificações ativadas neste aparelho.' } : { kind: 'error', text: r.error.message });
    if (r.ok) router.refresh();
  }
  async function disablePush() {
    const r = await bff('POST', 'notices/push-subscription/revoke', {});
    setMsg(r.ok ? { kind: 'success', text: 'Notificações desativadas.' } : { kind: 'error', text: r.error.message });
    if (r.ok) router.refresh();
  }
  return (
    <form onSubmit={save} noValidate className="space-y-4 rounded-xl border border-ink-muted/20 bg-surface p-4">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-medium">Quero ser avisado por</legend>
        {DELIVERY_CHANNELS.map((c) => (
          <div key={c}>
            <Checkbox label={DELIVERY_CHANNEL_LABELS[c]} checked={state[c]} disabled={!available[c]} onChange={(e) => setState({ ...state, [c]: e.target.checked })} />
            <p className="ml-7 text-xs text-ink-muted">
              {!available[c] ? 'O condomínio não contratou este canal.' : !has[c] ? (c === 'email' ? 'Você ainda não tem e-mail cadastrado.' : c === 'push' ? 'Ative as notificações neste aparelho abaixo.' : 'Você ainda não tem celular cadastrado.') : 'Contato cadastrado.'}
              {(c === 'sms' || c === 'whatsapp') && available[c] ? ' Só enviamos com a sua autorização.' : ''}
            </p>
          </div>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button className={buttonPrimary}>Salvar</button>
        {has.push ? (
          <button type="button" className={buttonSecondary} onClick={disablePush}>Desativar notificações neste aparelho</button>
        ) : (
          <button type="button" className={buttonSecondary} onClick={enablePush}>Ativar notificações neste aparelho</button>
        )}
      </div>
      <p className="text-xs text-ink-muted">Os avisos continuam sempre no mural. Aviso urgente pode chegar também por SMS ou WhatsApp, a menos que você tenha recusado o canal.</p>
    </form>
  );
}
