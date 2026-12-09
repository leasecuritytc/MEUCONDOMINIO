import { IllustrativeBadge } from './badge';

/**
 * Vídeo sem reprodução automática (WCAG 2.2.2), com controles nativos (teclado e leitor de tela),
 * carregando só os metadados até a pessoa dar o play. A descrição em texto acompanha o vídeo (1.2.1/1.2.3).
 */
export function VideoPlayer({
  title,
  description,
  poster,
  sources,
  illustrative = false,
}: {
  title: string;
  description: string;
  poster?: string;
  sources: Array<{ src: string; type: string }>;
  illustrative?: boolean;
}) {
  const descId = `video-${sources[0]?.src.replace(/[^a-z0-9]/gi, '')}`;
  return (
    <figure className="overflow-hidden rounded-2xl bg-brand text-white shadow-sm">
      <div className="relative">
        <video controls preload="metadata" playsInline poster={poster} aria-describedby={descId} className="aspect-video w-full bg-black object-cover">
          {sources.map((s) => (
            <source key={s.src} src={s.src} type={s.type} />
          ))}
          Seu navegador não toca este vídeo. <a href={sources[0]?.src}>Baixe o arquivo</a>.
        </video>
        {illustrative && <IllustrativeBadge className="pointer-events-none absolute right-3 top-3" label="Vídeo ilustrativo" />}
      </div>
      <figcaption className="px-4 py-3">
        <p className="font-semibold">{title}</p>
        <p id={descId} className="text-sm text-white/85">
          {description}
        </p>
      </figcaption>
    </figure>
  );
}
