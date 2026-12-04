import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ChannelPrefs, DeliveryChannel } from '@s3c/contracts';
import { PageHeader } from '@/components/shell/page-header';
import { PrefsForm } from '@/components/notices/prefs-form';
import { apiGet } from '@/lib/api';

export const metadata: Metadata = { title: 'Como quero ser avisado — Meu Condomínio' };
export const dynamic = 'force-dynamic';

export default async function PrefsPage() {
  const r = await apiGet<{ prefs: ChannelPrefs; has: Record<DeliveryChannel, boolean>; available: Record<DeliveryChannel, boolean> }>('/notices/preferences');
  if (!r.ok) {
    if (r.status === 401) redirect('/login?erro=sessao');
    redirect('/avisos');
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl space-y-4 px-4 py-8">
      <PageHeader title="Como quero ser avisado" back="/avisos" />
      <PrefsForm prefs={r.data.prefs} has={r.data.has} available={r.data.available} mockPush={process.env.CHANNELS_MOCK === '1'} />
    </main>
  );
}
