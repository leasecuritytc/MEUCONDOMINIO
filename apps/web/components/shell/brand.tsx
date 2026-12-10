import { TenantScope } from '@/components/branding/theme-scope';
import { loadTenantBranding } from '@/lib/branding';

/**
 * Marca: logo oficial da SECURITY3C sobre faixa verde-floresta, com o nome do produto.
 * Nas telas do condomínio com logo próprio (ADR-0024), ele entra no lugar; sem isso, nada muda.
 */
export async function Brand({ className = '' }: { className?: string }) {
  const tenant = await loadTenantBranding();
  // eslint-disable-next-line @next/next/no-img-element
  const security3c = <img src="/brand/security3c-logo.png" alt="SECURITY3C" width={32} height={37} className="h-9 w-auto" />;
  return (
    <div className={`inline-flex items-center gap-3 rounded-lg bg-brand px-3 py-2 text-brand-ink ${className}`}>
      {tenant?.logoUrl ? (
        <TenantScope fallback={security3c}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={tenant.logoUrl} alt={tenant.logoAlt ?? 'Logo do condomínio'} className="h-9 w-auto max-w-[8rem] object-contain" />
        </TenantScope>
      ) : (
        security3c
      )}
      <span className="text-sm font-semibold tracking-wide">Meu Condomínio</span>
    </div>
  );
}
