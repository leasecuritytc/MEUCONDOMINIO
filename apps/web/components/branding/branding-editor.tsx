'use client';

import { useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  BRANDING_DEFAULT,
  BRANDING_LIMITS,
  brandingContrastChecks,
  brandingCssVars,
  validateLogo,
  type ApiError,
  type PlatformBrandingView,
} from '@s3c/contracts';
import { Alert, buttonPrimary, buttonSecondary, Field, inputClass } from '@/components/ui/field';

type Colors = { primaryColor: string; secondaryColor: string; accentColor: string };
type LogoChoice = { kind: 'keep' } | { kind: 'remove' } | { kind: 'new'; base64: string; previewUrl: string; mime: string; size: number };

const HEX = /^#[0-9A-Fa-f]{6}$/;
const COLOR_FIELDS: Array<{ key: keyof Colors; label: string; hint: string }> = [
  { key: 'primaryColor', label: 'Cor primária', hint: 'Botões, links e ícones. Precisa de contraste com texto branco.' },
  { key: 'secondaryColor', label: 'Cor secundária (faixa da marca)', hint: 'Fundo da faixa com o logo, no topo do início.' },
  { key: 'accentColor', label: 'Cor de destaque', hint: 'Anel de foco do teclado e destaques sobre fundo branco.' },
];

async function send(method: 'PUT' | 'POST', tenantId: string, body: unknown): Promise<{ ok: true; data: PlatformBrandingView } | { ok: false; error: ApiError }> {
  const res = await fetch(`/api/identidade/superadmin/${tenantId}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (res.ok) return { ok: true, data: (await res.json()) as PlatformBrandingView };
  const error = ((await res.json().catch(() => null)) as ApiError | null) ?? { code: 'VALIDATION', message: 'Não foi possível gravar. Tente de novo.' };
  if (error.code === 'MFA_REQUIRED' || error.code === 'STEP_UP_REQUIRED') window.location.href = `/api/auth/login?aal=2&returnTo=${encodeURIComponent(window.location.pathname)}`;
  if (res.status === 401) window.location.href = `/login?erro=sessao&returnTo=${encodeURIComponent(window.location.pathname)}`;
  return { ok: false, error };
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Painel de identidade visual do condomínio (só superadmin): cores, logo, contraste WCAG e pré-visualização ao vivo. */
export function BrandingEditor({ initial }: { initial: PlatformBrandingView }) {
  const [saved, setSaved] = useState(initial);
  const [colors, setColors] = useState<Colors>({ primaryColor: initial.primaryColor, secondaryColor: initial.secondaryColor, accentColor: initial.accentColor });
  const [logo, setLogo] = useState<LogoChoice>({ kind: 'keep' });
  const [alt, setAlt] = useState(initial.logoAlt ?? '');
  const [logoError, setLogoError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const valid = COLOR_FIELDS.every((f) => HEX.test(colors[f.key]));
  const normalized = useMemo(
    () => (valid ? { primaryColor: colors.primaryColor.toUpperCase(), secondaryColor: colors.secondaryColor.toUpperCase(), accentColor: colors.accentColor.toUpperCase() } : null),
    [colors, valid],
  );
  const checks = normalized ? brandingContrastChecks(normalized) : [];
  const contrastOk = checks.length > 0 && checks.every((c) => c.ok);

  const previewLogo = logo.kind === 'new' ? logo.previewUrl : logo.kind === 'remove' ? null : saved.logoUrl;
  const hasLogoAfter = logo.kind === 'new' || (logo.kind === 'keep' && Boolean(saved.logoUrl));
  const altOk = !hasLogoAfter || alt.trim().length >= 3;
  const previewStyle = (normalized ? Object.fromEntries(Object.entries(brandingCssVars(normalized))) : {}) as CSSProperties;

  async function onFile(file: File | undefined) {
    setLogoError(null);
    if (!file) return;
    if (file.size > BRANDING_LIMITS.logoMaxBytes) {
      setLogoError(`Logo acima do limite de ${BRANDING_LIMITS.logoMaxBytes / 1024} KB.`);
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const v = validateLogo(bytes);
    if (!v.ok) {
      setLogoError(v.message);
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    const previewUrl = URL.createObjectURL(new Blob([bytes], { type: v.mime }));
    setLogo({ kind: 'new', base64: toBase64(bytes), previewUrl, mime: v.mime, size: bytes.length });
  }

  async function save() {
    if (!normalized || !contrastOk || !altOk) return;
    setBusy(true);
    setMsg(null);
    setFieldErrors({});
    const body = {
      ...normalized,
      logo: logo.kind === 'new' ? { base64: logo.base64, alt: alt.trim() } : logo.kind,
      logoAlt: logo.kind === 'keep' && saved.logoUrl ? alt.trim() : undefined,
      version: saved.version,
    };
    const r = await send('PUT', saved.tenantId, body);
    setBusy(false);
    if (!r.ok) {
      setFieldErrors(r.error.fields ?? {});
      setMsg({ kind: 'error', text: r.error.message });
      return;
    }
    setSaved(r.data);
    setLogo({ kind: 'keep' });
    if (fileRef.current) fileRef.current.value = '';
    setMsg({ kind: 'success', text: `Identidade gravada (versão ${r.data.version}). Síndico e moradores já veem no próximo acesso.` });
  }

  async function reset() {
    if (reason.trim().length < 5) return;
    setBusy(true);
    setMsg(null);
    const r = await send('POST', saved.tenantId, { reason: reason.trim(), version: saved.version });
    setBusy(false);
    if (!r.ok) {
      setMsg({ kind: 'error', text: r.error.message });
      return;
    }
    setSaved(r.data);
    setColors({ primaryColor: r.data.primaryColor, secondaryColor: r.data.secondaryColor, accentColor: r.data.accentColor });
    setLogo({ kind: 'keep' });
    setAlt('');
    setReason('');
    setMsg({ kind: 'success', text: 'Identidade da SECURITY3C restaurada para este condomínio.' });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_minmax(0,22rem)]">
      <div className="space-y-6">
        <div aria-live="polite">{msg && <Alert kind={msg.kind}>{msg.text}</Alert>}</div>

        <section aria-labelledby="cores" className="rounded-xl bg-surface p-4 sm:p-6">
          <h2 id="cores" className="mb-4 text-lg font-semibold">
            Cores
          </h2>
          <div className="space-y-5">
            {COLOR_FIELDS.map((f) => {
              const check = checks.find((c) => c.field === f.key);
              const err = fieldErrors[f.key] ?? (!HEX.test(colors[f.key]) ? 'Use o formato #RRGGBB' : undefined);
              return (
                <div key={f.key} className="flex items-end gap-3">
                  <input
                    type="color"
                    aria-label={`${f.label}: seletor visual`}
                    value={HEX.test(colors[f.key]) ? colors[f.key] : '#000000'}
                    onChange={(e) => setColors((c) => ({ ...c, [f.key]: e.target.value.toUpperCase() }))}
                    className="h-12 w-14 shrink-0 cursor-pointer rounded-lg border border-ink-muted/30 bg-surface p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  />
                  <Field
                    className="flex-1"
                    label={f.label}
                    value={colors[f.key]}
                    maxLength={7}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(e) => setColors((c) => ({ ...c, [f.key]: e.target.value.trim() }))}
                    error={err}
                    hint={
                      <>
                        {f.hint}
                        {check && (
                          <span className={`ml-1 font-medium ${check.ok ? 'text-success' : 'text-danger'}`}>
                            {check.ok ? '✓ Aprovado' : '✗ Reprovado'}: contraste {check.ratio.toFixed(2)}:1 (mínimo {check.min}:1).
                          </span>
                        )}
                      </>
                    }
                  />
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className={`${buttonSecondary} mt-4`}
            onClick={() => setColors({ ...BRANDING_DEFAULT })}
          >
            Usar as cores da SECURITY3C
          </button>
        </section>

        <section aria-labelledby="logo" className="rounded-xl bg-surface p-4 sm:p-6">
          <h2 id="logo" className="mb-1 text-lg font-semibold">
            Logo
          </h2>
          <p className="mb-4 text-sm text-ink-muted">PNG, WebP ou SVG até {BRANDING_LIMITS.logoMaxBytes / 1024} KB. O tipo é conferido pelo conteúdo do arquivo; SVG com script, eventos ou links externos é recusado.</p>
          <label htmlFor="logo-arquivo" className="mb-1 block text-sm font-medium">
            Arquivo do logo
          </label>
          <input
            id="logo-arquivo"
            ref={fileRef}
            type="file"
            accept="image/png,image/webp,image/svg+xml"
            aria-invalid={Boolean(logoError)}
            aria-describedby={logoError ? 'logo-erro' : undefined}
            onChange={(e) => onFile(e.target.files?.[0])}
            className={`${inputClass} border-ink-muted/30 pt-2.5 file:mr-3 file:rounded file:border-0 file:bg-surface-muted file:px-3 file:py-1 file:text-sm`}
          />
          {logoError && (
            <p id="logo-erro" role="alert" className="mt-1 text-sm text-danger">
              {logoError}
            </p>
          )}
          {logo.kind === 'new' && <p className="mt-2 text-sm text-ink-muted">Novo logo pronto: {Math.ceil(logo.size / 1024)} KB. Será enviado ao gravar.</p>}
          <Field
            className="mt-4"
            label="Descrição do logo (texto alternativo)"
            value={alt}
            maxLength={120}
            onChange={(e) => setAlt(e.target.value)}
            disabled={!hasLogoAfter}
            error={hasLogoAfter && !altOk ? 'Descreva o logo em pelo menos 3 caracteres' : fieldErrors.logo}
            hint="Lido por leitores de tela. Ex.: Logo do Residencial Jardim das Flores."
          />
          {(saved.logoUrl || logo.kind === 'new') && (
            <div className="mt-4 flex flex-wrap gap-2">
              {logo.kind !== 'keep' && (
                <button type="button" className={buttonSecondary} onClick={() => { setLogo({ kind: 'keep' }); setAlt(saved.logoAlt ?? ''); if (fileRef.current) fileRef.current.value = ''; }}>
                  Desfazer troca do logo
                </button>
              )}
              {saved.logoUrl && logo.kind !== 'remove' && (
                <button type="button" className={buttonSecondary} onClick={() => setLogo({ kind: 'remove' })}>
                  Voltar ao logo da SECURITY3C
                </button>
              )}
            </div>
          )}
          {logo.kind === 'remove' && <p className="mt-2 text-sm text-warning">O logo atual será removido ao gravar.</p>}
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={buttonPrimary} onClick={save} disabled={busy || !contrastOk || !altOk}>
            {busy ? 'Gravando…' : 'Gravar identidade'}
          </button>
          {!contrastOk && valid && <p className="text-sm text-danger">Ajuste as cores reprovadas no contraste antes de gravar.</p>}
        </div>

        {!saved.isDefault && (
          <section aria-labelledby="restaurar" className="rounded-xl border border-danger/30 bg-surface p-4 sm:p-6">
            <h2 id="restaurar" className="mb-1 text-lg font-semibold">
              Restaurar identidade da SECURITY3C
            </h2>
            <p className="mb-3 text-sm text-ink-muted">Volta às cores e ao logo padrão. A mudança fica registrada na auditoria com o motivo.</p>
            <Field label="Motivo" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} hint="Pelo menos 5 caracteres." />
            <button type="button" className={`${buttonSecondary} mt-3 border-danger/40 text-danger`} onClick={reset} disabled={busy || reason.trim().length < 5}>
              Restaurar padrão
            </button>
          </section>
        )}
      </div>

      <aside aria-labelledby="previa" className="lg:sticky lg:top-6 lg:self-start">
        <h2 id="previa" className="mb-3 text-lg font-semibold">
          Pré-visualização
        </h2>
        <div style={previewStyle} className="overflow-hidden rounded-xl border border-ink-muted/15 bg-surface-muted">
          <div className="p-4">
            <div className="inline-flex items-center gap-3 rounded-lg bg-brand px-3 py-2 text-brand-ink">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previewLogo ?? '/brand/security3c-logo.png'} alt={previewLogo ? alt || 'Logo do condomínio' : 'SECURITY3C'} className="h-9 w-auto max-w-[8rem] object-contain" />
              <span className="text-sm font-semibold tracking-wide">Meu Condomínio</span>
            </div>
            <p className="mt-4 text-lg font-semibold">Boa tarde, Ana</p>
            <p className="text-sm text-ink-muted">{saved.tenantName}</p>
            <div className="mt-4 rounded-lg bg-surface p-3">
              <p className="text-sm font-medium">Aviso: limpeza da caixa d'água</p>
              <a href="#previa" onClick={(e) => e.preventDefault()} className="text-sm font-medium text-primary underline">
                Ler aviso
              </a>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="inline-flex h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-white">Abrir chamado</span>
              <span className="inline-flex h-11 items-center rounded-lg border-2 border-accent px-4 text-sm font-medium">Foco do teclado</span>
            </div>
          </div>
        </div>
        <p className="mt-2 text-xs text-ink-muted">
          {saved.isDefault ? 'Este condomínio usa hoje a identidade da SECURITY3C.' : `Identidade própria gravada (versão ${saved.version}${saved.updatedAt ? `, ${new Date(saved.updatedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` : ''}).`}
        </p>
      </aside>
    </div>
  );
}
