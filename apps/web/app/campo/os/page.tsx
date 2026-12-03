import { Suspense } from 'react';
import { FieldDetail } from '@/components/field/field-detail';

/** Uma única tela serve todas as OS (?id=): assim a última versão guardada pelo service worker abre qualquer uma sem sinal. */
export default function FieldWorkOrderPage() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-muted">Carregando…</p>}>
      <FieldDetail />
    </Suspense>
  );
}
