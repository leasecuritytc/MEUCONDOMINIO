import type { Metadata } from 'next';
import { PRIVACY_VERSION as VERSION } from '@s3c/contracts';

export const metadata: Metadata = { title: 'Política de Privacidade — Meu Condomínio' };

export default function Page() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="mb-2 text-2xl font-semibold">Política de Privacidade</h1>
      <p className="mb-6 text-sm text-ink-muted">Versão {VERSION}</p>
      <div role="note" className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm">
        Texto provisório. O documento definitivo será redigido e revisado por advogado antes do piloto (história E9.4).
      </div>
    </main>
  );
}
