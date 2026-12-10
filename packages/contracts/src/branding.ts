import { z } from 'zod';

/**
 * Identidade visual por condomínio (ADR-0024): logo e três cores. Só o superadmin único edita;
 * todo o condomínio vê. Sem identidade própria, vale a identidade padrão da SECURITY3C.
 */

/** Identidade padrão da SECURITY3C (os mesmos valores de apps/web/app/globals.css). */
export const BRANDING_DEFAULT = {
  primaryColor: '#0B5D3A', // botões, links e ícones
  secondaryColor: '#0B2E1B', // faixa da marca (cabeçalho com o logo)
  accentColor: '#936826', // foco e destaques
} as const;

export const BRANDING_LIMITS = {
  logoMaxBytes: 512 * 1024,
  /** Texto branco sobre a cor primária e sobre a faixa: WCAG 1.4.3 (texto normal). */
  minTextContrast: 4.5,
  /** Anel de foco e destaques sobre o fundo branco: WCAG 1.4.11 (componentes de interface). */
  minUiContrast: 3,
} as const;

export const LOGO_MIMES = ['image/png', 'image/webp', 'image/svg+xml'] as const;
export type LogoMime = (typeof LOGO_MIMES)[number];

const HEX = /^#[0-9A-F]{6}$/;
export const hexColorSchema = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(z.string().regex(HEX, 'Use uma cor no formato #RRGGBB'));

export function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** Luminância relativa (WCAG 2.x). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste entre duas cores (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Escurece a cor misturando com preto (0 a 1). Usado no hover do botão. */
export function darken(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex([r * (1 - amount), g * (1 - amount), b * (1 - amount)]);
}

const WHITE = '#FFFFFF';
const CREAM = '#F7F1E1';

export interface ContrastCheck {
  field: 'primaryColor' | 'secondaryColor' | 'accentColor';
  label: string;
  against: string;
  ratio: number;
  min: number;
  ok: boolean;
}

/** As três conferências de contraste que a identidade precisa passar (mostradas na pré-visualização). */
export function brandingContrastChecks(c: { primaryColor: string; secondaryColor: string; accentColor: string }): ContrastCheck[] {
  const check = (field: ContrastCheck['field'], label: string, color: string, against: string, min: number): ContrastCheck => {
    const ratio = Math.round(contrastRatio(color, against) * 100) / 100;
    return { field, label, against, ratio, min, ok: ratio >= min };
  };
  return [
    check('primaryColor', 'Texto branco sobre a cor primária (botões)', c.primaryColor, WHITE, BRANDING_LIMITS.minTextContrast),
    check('secondaryColor', 'Texto claro sobre a faixa da marca', c.secondaryColor, CREAM, BRANDING_LIMITS.minTextContrast),
    check('accentColor', 'Destaque e foco sobre fundo branco', c.accentColor, WHITE, BRANDING_LIMITS.minUiContrast),
  ];
}

export const logoAltSchema = z.string().trim().min(3, 'Descreva o logo em pelo menos 3 caracteres').max(120);

/**
 * Gravação da identidade. `logo`: 'keep' mantém o atual, 'remove' volta ao logo da SECURITY3C,
 * ou o arquivo em base64 (PNG, WebP ou SVG, até 512 KB; o tipo é conferido pelos bytes na API).
 */
export const brandingInputSchema = z
  .object({
    primaryColor: hexColorSchema,
    secondaryColor: hexColorSchema,
    accentColor: hexColorSchema,
    logo: z.union([
      z.literal('keep'),
      z.literal('remove'),
      z.object({ base64: z.string().min(8).max(Math.ceil((BRANDING_LIMITS.logoMaxBytes * 4) / 3) + 8), alt: logoAltSchema }),
    ]),
    logoAlt: logoAltSchema.optional(),
    /** Versão lida pelo painel: se outra pessoa gravou antes, a API recusa (sem sobrescrever às cegas). */
    version: z.number().int().min(0),
  })
  .superRefine((v, ctx) => {
    for (const c of brandingContrastChecks(v)) {
      if (!c.ok) ctx.addIssue({ code: 'custom', path: [c.field], message: `Contraste ${c.ratio.toFixed(2)}:1 abaixo do mínimo ${c.min}:1 (${c.label.toLowerCase()})` });
    }
  });
export type BrandingInput = z.infer<typeof brandingInputSchema>;

export const brandingResetSchema = z.object({
  reason: z.string().trim().min(5, 'Explique o motivo em pelo menos 5 caracteres').max(300),
  version: z.number().int().min(0),
});
export type BrandingResetInput = z.infer<typeof brandingResetSchema>;

export interface TenantBrandingView {
  tenantId: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  /** URL do logo do condomínio; null usa o logo da SECURITY3C. */
  logoUrl: string | null;
  logoAlt: string | null;
  logoMime: LogoMime | null;
  /** true quando o condomínio ainda usa a identidade padrão (nenhuma gravação ou restaurada). */
  isDefault: boolean;
  version: number;
  updatedAt: string | null;
}

export interface PlatformBrandingView extends TenantBrandingView {
  tenantName: string;
  logoSizeBytes: number | null;
}

/** Caminho do logo servido pelo app web (proxy autenticado). */
export const tenantLogoUrl = (version: number) => `/api/identidade/logo?v=${version}`;
export const platformLogoUrl = (tenantId: string, version: number) => `/api/identidade/superadmin/${tenantId}/logo?v=${version}`;

// ---------- Logo: tipo pelos bytes e SVG seguro ----------

export interface SniffedLogo {
  mime: LogoMime;
}

function ascii(b: Uint8Array, start: number, len: number): string {
  return String.fromCharCode(...b.subarray(start, start + len));
}

/** Descobre o tipo pelos bytes (o nome e o content-type enviados não valem). */
export function sniffLogo(bytes: Uint8Array): SniffedLogo | null {
  if (bytes.length < 12) return null;
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => bytes[i] === v)) return { mime: 'image/png' };
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return { mime: 'image/webp' };
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 1024)).replace(/^﻿/, '').trimStart();
  if (/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return { mime: 'image/svg+xml' };
  return null;
}

/**
 * Confere um SVG por lista de permissões: só elementos de desenho e atributos de apresentação.
 * Qualquer script, evento, referência externa, entidade ou CSS com url()/@import é recusado (não "limpamos";
 * recusar é mais seguro). Devolve o motivo da recusa ou null quando o SVG é seguro.
 */
const SVG_ELEMENTS = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'desc',
  'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'use', 'symbol', 'metadata',
]);
const SVG_ATTRS = new Set([
  'xmlns', 'xmlns:xlink', 'version', 'id', 'class', 'viewbox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'd', 'points', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin',
  'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'transform', 'offset', 'stop-color', 'stop-opacity',
  'gradientunits', 'gradienttransform', 'spreadmethod', 'fx', 'fy', 'clip-path', 'clip-rule', 'clippathunits', 'mask', 'maskunits',
  'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'letter-spacing', 'dx', 'dy',
  'preserveaspectratio', 'href', 'xlink:href', 'role', 'aria-label', 'aria-hidden', 'style', 'xml:space', 'display', 'visibility',
]);

export function checkSvg(text: string): string | null {
  const src = text.replace(/^﻿/, '');
  if (/<!DOCTYPE|<!ENTITY/i.test(src)) return 'SVG com DOCTYPE ou entidades não é aceito';
  if (/<!\[CDATA\[/i.test(src)) return 'SVG com blocos CDATA não é aceito';
  if (/<\?(?!xml\s)/i.test(src)) return 'SVG com instruções de processamento não é aceito';
  const body = src.replace(/<!--[\s\S]*?-->/g, '').replace(/^<\?xml[^>]*\?>/i, '');
  const tagRe = /<\s*(\/?)\s*([a-zA-Z][\w:.-]*)([^>]*)>/g;
  let m: RegExpExecArray | null;
  let seen = 0;
  while ((m = tagRe.exec(body))) {
    seen++;
    const name = m[2]!.toLowerCase();
    if (!SVG_ELEMENTS.has(name)) return `Elemento <${m[2]}> não é permitido no logo`;
    if (m[1]) continue;
    const attrs = m[3]!.replace(/\/\s*$/, '');
    const attrRe = /([^\s=/]+)\s*(?:=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(attrs))) {
      const attr = a[1]!.toLowerCase();
      const value = (a[2] ?? '').replace(/^["']|["']$/g, '');
      if (!SVG_ATTRS.has(attr)) return `Atributo "${a[1]}" não é permitido no logo`;
      const decoded = value.replace(/&#x?[0-9a-f]+;?/gi, '?').replace(/\s+/g, '').toLowerCase();
      if ((attr === 'href' || attr === 'xlink:href') && !/^#[\w-]+$/.test(value.trim())) return 'O logo só pode referenciar partes de si mesmo (#id)';
      if (decoded.includes('javascript:') || decoded.includes('data:') || decoded.includes('?')) return `Valor do atributo "${a[1]}" não é permitido`;
      if (/url\(\s*['"]?(?!#)/i.test(value) || /@import|expression\(/i.test(value)) return 'O logo não pode carregar recursos externos';
    }
  }
  if (seen === 0) return 'Arquivo SVG vazio';
  // Texto fora de tags que pareça marcação quebrada (ex.: "<script" sem fechar) também é recusado.
  if (/<\s*[a-zA-Z]/.test(body.replace(tagRe, ''))) return 'SVG malformado';
  return null;
}

/** Confere o logo inteiro (tipo, tamanho e, se SVG, a lista de permissões). */
export function validateLogo(bytes: Uint8Array): { ok: true; mime: LogoMime } | { ok: false; message: string } {
  if (bytes.length === 0) return { ok: false, message: 'Arquivo vazio' };
  if (bytes.length > BRANDING_LIMITS.logoMaxBytes) return { ok: false, message: `Logo acima do limite de ${BRANDING_LIMITS.logoMaxBytes / 1024} KB` };
  const t = sniffLogo(bytes);
  if (!t) return { ok: false, message: 'Envie o logo em PNG, WebP ou SVG' };
  if (t.mime === 'image/svg+xml') {
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return { ok: false, message: 'SVG precisa estar em UTF-8' };
    }
    const why = checkSvg(text);
    if (why) return { ok: false, message: why };
  }
  return { ok: true, mime: t.mime };
}

/** Variáveis CSS do tema (formato "R G B", como em globals.css). Só as cores da marca mudam. */
export function brandingCssVars(c: { primaryColor: string; secondaryColor: string; accentColor: string }): Record<string, string> {
  const rgb = (hex: string) => hexToRgb(hex).join(' ');
  return {
    '--c-primary': rgb(c.primaryColor),
    '--c-primary-hover': rgb(darken(c.primaryColor, 0.2)),
    '--c-accent': rgb(c.accentColor),
    '--c-brand': rgb(c.secondaryColor),
  };
}
