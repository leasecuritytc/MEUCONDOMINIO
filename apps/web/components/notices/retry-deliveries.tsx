'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, buttonSecondary } from '@/components/ui/field';
import { bff } from '@/lib/client-api';

export function RetryDeliveries({ noticeId }: { noticeId: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const r = await bff<{ sent: number; failed: number }>('POST', `notices/${noticeId}/deliveries/retry`, {});
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'error', text: r.error.message });
    setMsg({ kind: r.data.failed ? 'error' : 'success', text: `Reenviados ${r.data.sent}; ainda com falha ${r.data.failed}.` });
    router.refresh();
  }
  return (
    <div className="mt-2 space-y-2">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <button type="button" className={buttonSecondary} onClick={go} disabled={busy}>
        {busy ? 'Reenviando…' : 'Tentar de novo os que falharam'}
      </button>
    </div>
  );
}
