'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { IllustrativeBadge } from './badge';
import type { Picture } from './illustrative';

/**
 * Galeria em grade com ampliação. Cada miniatura é um botão (teclado e leitor de tela);
 * a ampliação é um <dialog> modal: Esc fecha, setas trocam de foto, o foco volta à miniatura.
 */
export function Gallery({ pictures, label }: { pictures: Picture[]; label: string }) {
  const [index, setIndex] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const count = pictures.length;

  const go = useCallback((delta: number) => setIndex((i) => (i === null ? i : (i + delta + count) % count)), [count]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (index !== null && !d.open) d.showModal();
    if (index === null && d.open) d.close();
  }, [index]);

  const close = () => {
    setIndex(null);
    opener.current?.focus();
  };

  const current = index === null ? null : pictures[index];

  return (
    <>
      <ul aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {pictures.map((p, i) => (
          <li key={p.src} className={i === 0 && count >= 5 ? 'col-span-2 row-span-2' : ''}>
            <figure className="group relative h-full overflow-hidden rounded-xl bg-brand">
              <button
                type="button"
                onClick={(e) => {
                  opener.current = e.currentTarget;
                  setIndex(i);
                }}
                className="block h-full w-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-gold"
                aria-label={`Ampliar: ${p.title}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={i === 0 && count >= 5 ? p.src : (p.thumb ?? p.src)}
                  alt={p.alt}
                  loading="lazy"
                  decoding="async"
                  className="aspect-[4/3] h-full w-full object-cover transition duration-500 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                />
              </button>
              <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-8 text-sm font-semibold text-white">
                {p.title}
              </figcaption>
              {p.illustrative && <IllustrativeBadge className="pointer-events-none absolute left-2 top-2" label="Ilustrativa" />}
            </figure>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={close}
        onCancel={close}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') go(1);
          if (e.key === 'ArrowLeft') go(-1);
        }}
        className="w-[calc(100%-1rem)] max-w-5xl rounded-2xl bg-brand p-0 text-white shadow-2xl backdrop:bg-black/80"
      >
        {current && (
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-2 px-4 py-2">
              <h2 id={titleId} className="text-base font-semibold">
                {current.title}{' '}
                <span className="font-normal text-white/80">
                  · {index! + 1} de {count}
                </span>
              </h2>
              <button
                type="button"
                onClick={close}
                aria-label="Fechar"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-2xl hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
              >
                ×
              </button>
            </div>
            <div className="relative bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={current.src} alt={current.alt} className="mx-auto max-h-[70dvh] w-full object-contain" />
              {current.illustrative && <IllustrativeBadge className="absolute right-3 top-3" />}
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <button
                type="button"
                onClick={() => go(-1)}
                className="inline-flex min-h-[44px] items-center rounded-lg border border-white/40 px-4 text-sm font-medium hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
              >
                ← Anterior
              </button>
              <p className="hidden text-center text-sm text-white/85 sm:block">{current.alt}</p>
              <button
                type="button"
                onClick={() => go(1)}
                className="inline-flex min-h-[44px] items-center rounded-lg border border-white/40 px-4 text-sm font-medium hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
              >
                Próxima →
              </button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
