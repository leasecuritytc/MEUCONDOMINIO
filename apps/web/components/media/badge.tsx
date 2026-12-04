/** Selo que marca imagem ou vídeo ilustrativo (não é foto real do condomínio). Texto, não só cor. */
export function IllustrativeBadge({ className = '', label = 'Imagem ilustrativa' }: { className?: string; label?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-xs font-medium text-white ${className}`}>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M2 12.5 6 8l3 3 2-2 3 3.5" />
        <circle cx="11" cy="5" r="1.5" />
        <rect x="1" y="2" width="14" height="12" rx="2" />
      </svg>
      {label}
    </span>
  );
}
