import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse } from '@s3c/contracts';
import { ImportWizard } from '@/components/registry/import-wizard';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Importar planilha — Meu Condomínio' };
export const dynamic = 'force-dynamic';

/** Importação do cadastro por planilha (E2.4): modelo, prévia com erros por linha e dois modos. */
export default async function ImportPage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok) {
    if (me.error?.code === 'MFA_REQUIRED') redirect('/api/auth/login?aal=2&returnTo=/cadastro/importar');
    redirect('/inicio');
  }
  const p = me.data.permissions;
  if (!p.includes('structure.write') || !p.includes('people.write')) redirect('/cadastro');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader title="Importar planilha" subtitle={me.data.tenant?.legalName} back="/cadastro" />
      <ImportWizard />
    </main>
  );
}
