import { describe, expect, it } from 'vitest';
import { BRANDING_DEFAULT, brandingCssVars, brandingInputSchema, checkSvg, contrastRatio, sniffLogo, validateLogo } from './branding.js';

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);

describe('identidade visual por condomínio', () => {
  it('contraste segue a fórmula da WCAG', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 1);
  });

  it('a identidade padrão da SECURITY3C passa nas conferências', () => {
    expect(brandingInputSchema.safeParse({ ...BRANDING_DEFAULT, logo: 'keep', version: 0 }).success).toBe(true);
  });

  it('recusa cor primária clara demais para texto branco e aceita minúsculas', () => {
    const r = brandingInputSchema.safeParse({ ...BRANDING_DEFAULT, primaryColor: '#ffd700', logo: 'keep', version: 0 });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]!.path).toEqual(['primaryColor']);
    const ok = brandingInputSchema.parse({ ...BRANDING_DEFAULT, primaryColor: '#1d4ed8', logo: 'keep', version: 0 });
    expect(ok.primaryColor).toBe('#1D4ED8');
  });

  it('recusa formato de cor inválido', () => {
    expect(brandingInputSchema.safeParse({ ...BRANDING_DEFAULT, accentColor: 'red', logo: 'keep', version: 0 }).success).toBe(false);
  });

  it('descobre o tipo pelos bytes', () => {
    expect(sniffLogo(PNG)?.mime).toBe('image/png');
    expect(sniffLogo(enc('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'))?.mime).toBe('image/svg+xml');
    expect(sniffLogo(enc('GIF89a-----------'))).toBeNull();
    expect(validateLogo(new Uint8Array(600 * 1024)).ok).toBe(false);
  });

  it('aceita SVG de desenho simples', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#000"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/><use href="#g"/><text x="1" y="5">A</text></svg>';
    expect(checkSvg(svg)).toBeNull();
    expect(validateLogo(enc(svg))).toEqual({ ok: true, mime: 'image/svg+xml' });
  });

  it.each([
    ['script', '<svg><script>alert(1)</script></svg>'],
    ['evento', '<svg onload="alert(1)"></svg>'],
    ['foreignObject', '<svg><foreignObject><div/></foreignObject></svg>'],
    ['href externo', '<svg><use href="https://x.com/a.svg#b"/></svg>'],
    ['javascript em href', '<svg><a xlink:href="javascript:alert(1)"/></svg>'],
    ['entidade', '<!DOCTYPE svg [<!ENTITY x "y">]><svg></svg>'],
    ['css externo', '<svg><rect style="fill:url(https://x.com/p.png)"/></svg>'],
    ['import', '<svg><rect style="@import \'x.css\'"/></svg>'],
    ['image', '<svg><image href="#a"/></svg>'],
    ['entidade numérica', '<svg><rect fill="&#106;avascript:x"/></svg>'],
    ['style', '<svg><style>rect{}</style></svg>'],
  ])('recusa SVG com %s', (_, svg) => {
    expect(checkSvg(svg)).not.toBeNull();
  });

  it('gera variáveis CSS no formato R G B', () => {
    const v = brandingCssVars({ primaryColor: '#1D4ED8', secondaryColor: '#0F172A', accentColor: '#B45309' });
    expect(v['--c-primary']).toBe('29 78 216');
    expect(v['--c-brand']).toBe('15 23 42');
    expect(v['--c-primary-hover']).not.toBe(v['--c-primary']);
  });
});
