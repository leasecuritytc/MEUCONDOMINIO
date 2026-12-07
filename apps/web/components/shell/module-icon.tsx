/** Ícones dos módulos (traço simples, decorativos: o nome do módulo está no texto). */
const PATHS: Record<string, string> = {
  avisos: 'M4 10v4h3l5 4V6L7 10H4zm12-2a5 5 0 0 1 0 8m2-11a9 9 0 0 1 0 14',
  chamados: 'M4 5h16v10H9l-5 4V5zm4 4h8m-8 3h5',
  financeiro: 'M3 6h18v12H3zM3 10h18M7 15h3',
  cobrancas: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6m-6 4h6',
  cadastro: 'M4 21V5l8-3 8 3v16M9 21v-5h6v5M8 8h2m4 0h2M8 12h2m4 0h2',
  unidade: 'M3 11l9-7 9 7v10H3zM9 21v-6h6v6',
  colaboradores: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-6 9a6 6 0 0 1 12 0M17 11a3 3 0 1 0 0-6m2 15a6 6 0 0 0-3-5',
  assinatura: 'M6 3h9l3 3v15H6zM9 13l2 2 4-4',
  privacidade: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4',
  campo: 'M7 2h10v20H7zM11 18h2',
  os: 'M14 6l4 4-9 9H5v-4zM13 7l4 4',
  manutencao: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z',
  programadas: 'M4 5h16v16H4zM4 9h16M8 3v4m8-4v4M8 14h3',
  relatorios: 'M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4',
  auditoria: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12l6 6',
};

export function ModuleIcon({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={PATHS[name] ?? PATHS.cadastro} />
      </svg>
    </span>
  );
}
