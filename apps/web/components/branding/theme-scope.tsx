'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * Telas que continuam sempre com a identidade da SECURITY3C, mesmo com um condomínio selecionado:
 * console do superadmin, seletor de condomínio, visão de apoio e telas públicas.
 */
const PLATFORM_PREFIXES = ['/superadmin', '/selecionar-condominio', '/apoio', '/login', '/convite', '/ficha', '/cadastro-morador', '/termos', '/privacidade'];

export function isTenantScreen(pathname: string | null): boolean {
  if (!pathname) return false;
  return !PLATFORM_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Renderiza o conteúdo só nas telas do condomínio; nas da plataforma, mostra o `fallback`. */
export function TenantScope({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return <>{isTenantScreen(usePathname()) ? children : fallback}</>;
}
