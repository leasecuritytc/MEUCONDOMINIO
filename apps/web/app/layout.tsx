import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { cookies } from 'next/headers';
import { TenantTheme } from '@/components/branding/tenant-theme';
import { rolesLabel } from '@/lib/labels';
import { VIEW_AS_COOKIE, parseViewAs } from '@/lib/session';
import './globals.css';

// Inter servida do próprio app (pacote @fontsource-variable/inter, licença OFL): o build não depende do Google Fonts.
const inter = localFont({
  src: '../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  variable: '--font-inter',
  weight: '100 900',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'MEUCONDOMINIO',
  description: 'Gestão condominial com segurança integrada — SECURITY3C',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0B2E1B' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const viewAs = parseViewAs(cookies().get(VIEW_AS_COOKIE)?.value);
  return (
    <html lang="pt-BR" className={inter.variable}>
      <body className="min-h-dvh bg-surface-muted font-sans text-ink antialiased">
        <TenantTheme />
        {viewAs && (
          <div role="status" className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 bg-brand px-4 py-2 text-sm text-brand-ink">
            <span>
              <strong>Visão de apoio:</strong> você está vendo como {viewAs.name} ({rolesLabel(viewAs.roles as never)}). Somente leitura.
            </span>
            <form method="post" action="/api/apoio">
              <input type="hidden" name="sair" value="1" />
              <button type="submit" className="min-h-[44px] rounded-lg border border-current px-3 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                Sair da visão
              </button>
            </form>
          </div>
        )}
        {children}
      </body>
    </html>
  );
}
