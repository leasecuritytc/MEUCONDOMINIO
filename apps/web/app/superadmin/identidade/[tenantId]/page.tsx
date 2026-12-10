import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { PlatformBrandingView } from '@s3c/contracts';
import { BrandingEditor } from '@/components/branding/branding-editor';
import { PageHeader } from '@/components/shell/page-header';
import { platformGet, requireSuperadmin } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Editar identidade visual — Superadmin' };
export const dynamic = 'force-dynamic';

export default async function EditarIdentidadePage({ params }: { params: { tenantId: string } }) {
  if (!/^[0-9a-f-]{36}$/.test(params.tenantId)) notFound();
  await requireSuperadmin();
  const branding = await platformGet<PlatformBrandingView>(`/platform/branding/tenants/${params.tenantId}`, `/superadmin/identidade/${params.tenantId}`);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader title={`Identidade visual: ${branding.tenantName}`} subtitle="As alterações ficam na auditoria do condomínio." back="/superadmin/identidade" />
      <BrandingEditor initial={branding} />
    </main>
  );
}
