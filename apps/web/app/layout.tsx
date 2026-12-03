import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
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

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0B3D91' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={inter.variable}>
      <body className="min-h-dvh bg-surface-muted font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
