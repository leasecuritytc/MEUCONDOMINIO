import type { ReactNode } from 'react';

/**
 * Estado vazio ilustrado. Os desenhos usam as cores do tema (variáveis CSS), então acompanham
 * a identidade do condomínio. São decorativos (aria-hidden): a mensagem está no texto.
 */
export type EmptyArt = 'avisos' | 'chamados' | 'fotos' | 'cobrancas' | 'manutencao' | 'tudo-certo';

const P = 'rgb(var(--c-primary))';
const B = 'rgb(var(--c-brand, 11 46 27))';
const G = 'rgb(var(--c-gold, 204 160 83))';
const S = 'rgb(var(--c-surface))';
const M = 'rgb(var(--c-surface-muted))';

function Base({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 200 140" className="mx-auto h-32 w-auto sm:h-36">
      <ellipse cx="100" cy="128" rx="74" ry="8" fill={B} opacity="0.12" />
      <circle cx="100" cy="68" r="58" fill={P} opacity="0.08" />
      {children}
    </svg>
  );
}

const ART: Record<EmptyArt, ReactNode> = {
  avisos: (
    <Base>
      <rect x="44" y="30" width="112" height="80" rx="8" fill={S} stroke={B} strokeWidth="3" />
      <rect x="44" y="30" width="112" height="16" rx="8" fill={B} />
      <circle cx="56" cy="38" r="3" fill={G} />
      <rect x="58" y="58" width="58" height="7" rx="3.5" fill={P} opacity="0.85" />
      <rect x="58" y="72" width="84" height="5" rx="2.5" fill={B} opacity="0.25" />
      <rect x="58" y="83" width="70" height="5" rx="2.5" fill={B} opacity="0.25" />
      <path d="M140 88 l14 -10 v30 l-14 -10 z" fill={G} />
      <rect x="128" y="88" width="12" height="10" rx="2" fill={G} />
    </Base>
  ),
  chamados: (
    <Base>
      <path
        d="M40 40 h80 a10 10 0 0 1 10 10 v34 a10 10 0 0 1 -10 10 h-50 l-16 14 v-14 h-14 a10 10 0 0 1 -10 -10 v-34 a10 10 0 0 1 10 -10z"
        fill={S}
        stroke={B}
        strokeWidth="3"
      />
      <path d="M96 60 h56 a8 8 0 0 1 8 8 v28 a8 8 0 0 1 -8 8 h-6 v12 l-14 -12 h-36 a8 8 0 0 1 -8 -8 v-28 a8 8 0 0 1 8 -8z" fill={P} />
      <circle cx="108" cy="82" r="4" fill={S} />
      <circle cx="124" cy="82" r="4" fill={S} />
      <circle cx="140" cy="82" r="4" fill={S} />
      <rect x="52" y="54" width="40" height="6" rx="3" fill={B} opacity="0.3" />
    </Base>
  ),
  fotos: (
    <Base>
      <rect x="62" y="28" width="96" height="72" rx="8" fill={M} stroke={B} strokeWidth="3" transform="rotate(8 110 64)" />
      <rect x="42" y="36" width="100" height="76" rx="8" fill={S} stroke={B} strokeWidth="3" />
      <rect x="50" y="44" width="84" height="52" rx="4" fill={P} opacity="0.15" />
      <path d="M50 96 l24 -26 l16 16 l12 -12 l32 22 z" fill={P} />
      <circle cx="116" cy="58" r="7" fill={G} />
    </Base>
  ),
  cobrancas: (
    <Base>
      <path d="M62 22 h76 v96 l-10 -7 l-9 7 l-9 -7 l-9 7 l-10 -7 l-9 7 l-10 -7 l-10 7 z" fill={S} stroke={B} strokeWidth="3" />
      <rect x="74" y="38" width="52" height="6" rx="3" fill={B} opacity="0.3" />
      <rect x="74" y="52" width="40" height="6" rx="3" fill={B} opacity="0.3" />
      <circle cx="100" cy="84" r="16" fill={P} />
      <path d="M92 84 l6 6 l11 -12" stroke={S} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Base>
  ),
  manutencao: (
    <Base>
      <rect x="56" y="34" width="56" height="84" rx="4" fill={S} stroke={B} strokeWidth="3" />
      {[0, 1, 2, 3].map((r) =>
        [0, 1].map((c) => (
          <rect key={`${r}${c}`} x={66 + c * 22} y={44 + r * 18} width="14" height="10" rx="2" fill={(r + c) % 3 ? P : G} opacity={(r + c) % 3 ? 0.35 : 1} />
        )),
      )}
      <g transform="rotate(-35 134 74)">
        <rect x="128" y="56" width="12" height="56" rx="6" fill={B} />
        <path d="M120 48 a16 16 0 1 0 28 0 l-6 6 h-16 z" fill={G} />
      </g>
    </Base>
  ),
  'tudo-certo': (
    <Base>
      <path d="M100 22 l40 14 v30 c0 28 -18 44 -40 52 c-22 -8 -40 -24 -40 -52 v-30 z" fill={B} />
      <path d="M100 32 l30 10 v24 c0 21 -13 33 -30 40 c-17 -7 -30 -19 -30 -40 v-24 z" fill={P} />
      <path d="M86 68 l10 10 l18 -20" stroke={G} strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Base>
  ),
};

export function EmptyState({ art, title, children, action }: { art: EmptyArt; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-ink-muted/30 bg-surface px-6 py-8 text-center">
      {ART[art]}
      <p className="mt-3 text-base font-semibold">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-sm text-sm text-ink-muted">{children}</div>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
