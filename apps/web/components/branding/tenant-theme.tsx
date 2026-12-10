import { brandingCssVars } from '@s3c/contracts';
import { loadTenantBranding } from '@/lib/branding';
import { TenantScope } from './theme-scope';

const HEX = /^#[0-9A-F]{6}$/;

/**
 * Sobrescreve só as variáveis de cor da marca (--c-primary, --c-primary-hover, --c-accent, --c-brand)
 * quando o condomínio ativo tem identidade própria, e só nas telas do condomínio (console do superadmin,
 * seletor e telas públicas seguem com a SECURITY3C). Sem identidade, não renderiza nada.
 */
export async function TenantTheme() {
  const b = await loadTenantBranding();
  if (!b || ![b.primaryColor, b.secondaryColor, b.accentColor].every((c) => HEX.test(c))) return null;
  const vars = Object.entries(brandingCssVars(b))
    .map(([k, v]) => `${k}: ${v};`)
    .join(' ');
  return (
    <TenantScope>
      <style data-tenant-theme={b.tenantId}>{`:root:not(.dark) { ${vars} }`}</style>
    </TenantScope>
  );
}
