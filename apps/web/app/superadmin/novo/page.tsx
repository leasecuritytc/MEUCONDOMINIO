import type { Metadata } from 'next';
import { ProvisionWizard } from '@/components/admin/provision-wizard';
import { PageHeader } from '@/components/shell/page-header';

export const metadata: Metadata = { title: 'Novo contratante — Meu Condomínio' };

export default function NewTenantPage() {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-xl px-4 py-8">
      <PageHeader title="Novo contratante" subtitle="Cadastro em 3 etapas; o síndico recebe um convite" back="/superadmin" />
      <ProvisionWizard />
    </main>
  );
}
