import type { ReactNode } from 'react';
import { IllustrativeBadge } from './badge';
import type { Picture } from './illustrative';

/**
 * Faixa de abertura com foto. O degradê verde-floresta sob o texto garante contraste AA do texto claro
 * em qualquer foto. A imagem é decorativa para leitores de tela quando o texto já diz o essencial,
 * mas mantemos o alt da foto (é a fachada do condomínio, informação útil).
 */
export function Hero({
  picture,
  eyebrow,
  title,
  subtitle,
  children,
  size = 'md',
}: {
  picture: Picture;
  eyebrow?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
  size?: 'md' | 'lg';
}) {
  return (
    <section
      aria-labelledby="hero-titulo"
      className={`relative isolate overflow-hidden rounded-2xl bg-brand ${size === 'lg' ? 'min-h-[320px] sm:min-h-[420px]' : 'min-h-[240px] sm:min-h-[300px]'}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={picture.src}
        srcSet={picture.thumb ? `${picture.thumb} 640w, ${picture.src} 1600w` : undefined}
        sizes="(min-width: 1024px) 1024px, 100vw"
        alt={picture.alt}
        className="absolute inset-0 -z-10 h-full w-full object-cover"
        fetchPriority="high"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-t from-brand via-brand/85 to-brand/40 sm:bg-gradient-to-r sm:from-brand sm:via-brand/70 sm:to-transparent"
      />
      {picture.illustrative && <IllustrativeBadge className="pointer-events-none absolute right-3 top-3" />}
      <div
        className={`flex h-full flex-col justify-end gap-3 p-5 pt-14 sm:max-w-xl sm:p-8 ${size === 'lg' ? 'min-h-[320px] sm:min-h-[420px]' : 'min-h-[240px] sm:min-h-[300px]'}`}
      >
        {eyebrow && <div className="text-sm font-semibold uppercase tracking-wider text-gold">{eyebrow}</div>}
        <h1 id="hero-titulo" className="text-2xl font-semibold leading-tight text-white sm:text-4xl">
          {title}
        </h1>
        {subtitle && <div className="text-sm text-white/90 sm:text-base">{subtitle}</div>}
        {children && <div className="mt-2 flex flex-wrap gap-2">{children}</div>}
      </div>
    </section>
  );
}

/** Botões sobre a foto: claro (principal) e contorno (secundário), ambos com 44 px e foco visível. */
export const heroButton =
  'inline-flex min-h-[44px] items-center justify-center rounded-lg bg-surface-muted px-4 text-sm font-semibold text-brand transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-brand';
export const heroButtonGhost =
  'inline-flex min-h-[44px] items-center justify-center rounded-lg border border-white/60 px-4 text-sm font-semibold text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-brand';
