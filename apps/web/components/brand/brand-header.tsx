/** Cabeçalho das telas públicas: logo oficial da SECURITY3C (sem alterar proporção ou cores) e o nome do produto. */
export function BrandHeader() {
  return (
    <div className="mb-6 flex flex-col items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/security3c-selo.png" alt="SECURITY3C" width={104} height={121} className="h-[121px] w-[104px]" />
      <p className="text-sm font-semibold tracking-wide text-primary">MEUCONDOMINIO</p>
    </div>
  );
}
