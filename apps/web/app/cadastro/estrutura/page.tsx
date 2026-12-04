import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { CurrentTenantResponse, StructureNode } from '@s3c/contracts';
import { StructureManager } from '@/components/registry/structure-manager';
import { PageHeader } from '@/components/shell/page-header';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Estrutura — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function StructurePage() {
  const me = await apiGet<CurrentTenantResponse>('/me/tenant');
  if (!me.ok || !me.data.permissions.includes('structure.write')) redirect('/cadastro');
  const structures = await apiGet<StructureNode[]>('/registry/structures');
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl px-4 py-8">
      <PageHeader title="Estrutura e geração em lote" subtitle={me.data.tenant?.legalName} back="/cadastro" />
      <StructureManager initial={structures.ok ? structures.data : []} subtype={me.data.tenant?.subtype ?? 'vertical'} />
    </main>
  );
}
