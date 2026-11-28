import Link from 'next/link';
import { LogoutButton } from './logout-button';

/** Cabeçalho das páginas internas, com volta ao início. */
export function PageHeader({ title, subtitle, back = '/inicio' }: { title: string; subtitle?: string; back?: string }) {
  return (
    <header className="mb-6">
      <div className="mb-4 flex items-center justify-between">
        <Link
          href={back}
          className="flex min-h-[44px] items-center text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          ← Voltar
        </Link>
        <LogoutButton />
      </div>
      <h1 className="text-2xl font-semibold">{title}</h1>
      {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
    </header>
  );
}
