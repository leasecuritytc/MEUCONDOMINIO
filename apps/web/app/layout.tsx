import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: 'S3C Condo',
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
