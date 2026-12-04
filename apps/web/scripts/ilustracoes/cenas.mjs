/**
 * Cenas ilustrativas do Meu Condomínio, desenhadas em SVG (sem fotos de terceiros e sem pessoas).
 * Paleta da SECURITY3C: verde-floresta, dourado e creme. Saída: arquivos SVG que o gerar.mjs rasteriza.
 */

// ---------- utilidades ----------
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f = (n) => Math.round(n * 10) / 10;

export const PAL = {
  brand: '#0B2E1B',
  forest: '#0B5D3A',
  leaf: '#1F7A4D',
  leafLight: '#3F9A62',
  gold: '#CCA053',
  goldLight: '#F3D589',
  cream: '#F7F1E1',
  stone: '#E9DFC6',
  ink: '#16201A',
};

/** Temas de luz: dia dourado, entardecer e noite. */
export const SKIES = {
  dourado: { top: '#F7E7C1', mid: '#F3D589', low: '#E9B872', sun: '#FFF4D6', haze: '#FBEFD6', lit: 0.12, glass: '#9FC6C0', wall: '#F4EBDD', wallShade: '#D9CBB0', far: '#C9B98F' },
  entardecer: { top: '#1D3B3A', mid: '#B8735A', low: '#F0B26B', sun: '#FFD9A0', haze: '#F6C58E', lit: 0.45, glass: '#3E5D61', wall: '#E8D6BE', wallShade: '#BFA585', far: '#7E6A5B' },
  noite: { top: '#07170F', mid: '#0E2A1F', low: '#24453A', sun: '#F7F1E1', haze: '#2E4D40', lit: 0.62, glass: '#17302A', wall: '#3B4A42', wallShade: '#2A362F', far: '#1C2D25' },
};

function defs(sky, id = 's') {
  return `
  <defs>
    <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${sky.top}"/><stop offset="0.55" stop-color="${sky.mid}"/><stop offset="1" stop-color="${sky.low}"/>
    </linearGradient>
    <radialGradient id="${id}-sun" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${sky.sun}" stop-opacity="1"/><stop offset="0.35" stop-color="${sky.sun}" stop-opacity="0.55"/><stop offset="1" stop-color="${sky.sun}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${id}-glass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${sky.glass}" stop-opacity="0.95"/><stop offset="1" stop-color="${sky.glass}" stop-opacity="0.7"/>
    </linearGradient>
    <linearGradient id="${id}-lit" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFE9B0"/><stop offset="1" stop-color="#F2BE5C"/>
    </linearGradient>
    <linearGradient id="${id}-ground" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${PAL.leafLight}"/><stop offset="1" stop-color="${PAL.forest}"/>
    </linearGradient>
    <linearGradient id="${id}-water" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7FD3D0"/><stop offset="1" stop-color="#2E9C9A"/>
    </linearGradient>
    <linearGradient id="${id}-shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/>
    </linearGradient>
    <filter id="${id}-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="${id}-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>
    <filter id="${id}-grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n"/>
      <feColorMatrix in="n" type="saturate" values="0"/>
      <feComponentTransfer><feFuncA type="table" tableValues="0 0.06"/></feComponentTransfer>
      <feBlend in2="SourceGraphic" mode="multiply"/>
    </filter>
  </defs>`;
}

// ---------- elementos ----------
function skyAndSun(W, H, sky, id, sunX, sunY, sunR) {
  return `<rect width="${W}" height="${H}" fill="url(#${id}-sky)"/>
  <circle cx="${sunX}" cy="${sunY}" r="${sunR * 3.2}" fill="url(#${id}-sun)"/>
  <circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="${sky.sun}" opacity="0.95"/>`;
}

function clouds(W, r, color, n, yMax) {
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = r() * W;
    const y = 40 + r() * yMax;
    const s = 0.6 + r() * 1.2;
    out += `<g opacity="${f(0.35 + r() * 0.35)}" fill="${color}" transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">
      <ellipse cx="0" cy="0" rx="70" ry="16"/><ellipse cx="30" cy="-10" rx="40" ry="18"/><ellipse cx="-28" cy="-6" rx="34" ry="13"/></g>`;
  }
  return out;
}

function farCity(W, baseY, r, color) {
  let x = -20;
  let d = `M -20 ${baseY}`;
  while (x < W + 40) {
    const w = 30 + r() * 70;
    const h = 30 + r() * 120;
    d += ` L ${f(x)} ${f(baseY - h)} L ${f(x + w)} ${f(baseY - h)}`;
    x += w + r() * 10;
  }
  d += ` L ${W + 40} ${baseY} Z`;
  return `<path d="${d}" fill="${color}" opacity="0.55"/>`;
}

/** Torre residencial moderna com sacadas e janelas (algumas acesas). */
function tower(o) {
  const { x, y, w, h, floors, cols, sky, r, id, accent = PAL.gold, crown = true, litBoost = 0 } = o;
  const fh = h / floors;
  const cw = w / cols;
  let g = `<g>`;
  // sombra no chão
  g += `<ellipse cx="${f(x + w / 2)}" cy="${f(y + h + 4)}" rx="${f(w * 0.62)}" ry="10" fill="#000" opacity="0.18" filter="url(#${id}-soft)"/>`;
  // corpo
  g += `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${sky.wall}"/>`;
  g += `<rect x="${f(x + w * 0.72)}" y="${f(y)}" width="${f(w * 0.28)}" height="${f(h)}" fill="${sky.wallShade}" opacity="0.65"/>`;
  // coroamento
  if (crown) {
    g += `<rect x="${f(x - 6)}" y="${f(y - 14)}" width="${f(w + 12)}" height="16" rx="2" fill="${PAL.brand}"/>`;
    g += `<rect x="${f(x + w * 0.3)}" y="${f(y - 40)}" width="${f(w * 0.4)}" height="26" fill="${sky.wallShade}"/>`;
    g += `<rect x="${f(x - 6)}" y="${f(y - 2)}" width="${f(w + 12)}" height="3" fill="${accent}"/>`;
  }
  for (let fl = 0; fl < floors; fl++) {
    const fy = y + fl * fh;
    // laje/sacada
    g += `<rect x="${f(x - 4)}" y="${f(fy + fh - 5)}" width="${f(w + 8)}" height="5" fill="${PAL.cream}" opacity="0.9"/>`;
    for (let c = 0; c < cols; c++) {
      const wx = x + c * cw + cw * 0.14;
      const wy = fy + fh * 0.16;
      const ww = cw * 0.72;
      const wh = fh * 0.62;
      const lit = r() < sky.lit + litBoost;
      g += `<rect x="${f(wx)}" y="${f(wy)}" width="${f(ww)}" height="${f(wh)}" rx="1.5" fill="${lit ? `url(#${id}-lit)` : `url(#${id}-glass)`}"/>`;
      if (!lit) g += `<path d="M ${f(wx + ww * 0.15)} ${f(wy + wh)} L ${f(wx + ww * 0.55)} ${f(wy)} L ${f(wx + ww * 0.75)} ${f(wy)} L ${f(wx + ww * 0.35)} ${f(wy + wh)} Z" fill="#fff" opacity="0.14"/>`;
      // guarda-corpo de vidro
      g += `<rect x="${f(wx - 2)}" y="${f(fy + fh - 14)}" width="${f(ww + 4)}" height="9" fill="#fff" opacity="0.22"/>`;
    }
  }
  // térreo / pilotis
  g += `<rect x="${f(x)}" y="${f(y + h - 2)}" width="${f(w)}" height="4" fill="${accent}" opacity="0.9"/>`;
  g += `</g>`;
  return g;
}

function tree(x, y, s, r, kind = 'round', tone = 0) {
  const greens = [PAL.forest, PAL.leaf, PAL.leafLight, '#2C6B45'];
  const c1 = greens[(tone + 0) % greens.length];
  const c2 = greens[(tone + 1) % greens.length];
  const c3 = greens[(tone + 2) % greens.length];
  if (kind === 'palm') {
    let g = `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">`;
    g += `<path d="M -4 0 C -2 -60 6 -120 14 -170 L 20 -170 C 12 -120 6 -60 6 0 Z" fill="#7A5A33"/>`;
    for (let i = 0; i < 7; i++) {
      const a = -160 + i * 26 + r() * 8;
      g += `<path transform="translate(17 -170) rotate(${f(a)})" d="M 0 0 C 30 -18 70 -10 95 14 C 66 0 34 -2 0 6 Z" fill="${i % 2 ? c1 : c2}"/>`;
    }
    return g + `</g>`;
  }
  if (kind === 'cone') {
    return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">
      <rect x="-4" y="-20" width="8" height="22" fill="#6B4E2E"/>
      <path d="M 0 -150 C 26 -110 40 -60 34 -22 L -34 -22 C -40 -60 -26 -110 0 -150 Z" fill="${c1}"/>
      <path d="M 0 -150 C 12 -110 20 -60 18 -22 L 34 -22 C 40 -60 26 -110 0 -150 Z" fill="#000" opacity="0.12"/></g>`;
  }
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">
    <rect x="-5" y="-48" width="10" height="50" fill="#6B4E2E"/>
    <circle cx="-26" cy="-70" r="34" fill="${c1}"/><circle cx="22" cy="-74" r="36" fill="${c2}"/><circle cx="-2" cy="-104" r="38" fill="${c3}"/>
    <circle cx="20" cy="-62" r="26" fill="#000" opacity="0.1"/></g>`;
}

function lamp(x, y, s, on, id) {
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">
    ${on ? `<circle cx="0" cy="-92" r="26" fill="#FFE2A0" opacity="0.45" filter="url(#${id}-glow)"/>` : ''}
    <rect x="-2" y="-90" width="4" height="90" fill="${PAL.brand}"/>
    <rect x="-9" y="-100" width="18" height="12" rx="3" fill="${on ? '#FFE2A0' : PAL.cream}" stroke="${PAL.brand}" stroke-width="2"/></g>`;
}

function hedge(x, y, w, h) {
  let g = `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(h / 2)}" fill="${PAL.forest}"/>`;
  g += `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h * 0.4)}" rx="${f(h * 0.2)}" fill="${PAL.leafLight}" opacity="0.5"/>`;
  return g;
}

function gatehouse(x, y, s, sky, id, night) {
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">
    <ellipse cx="80" cy="4" rx="120" ry="10" fill="#000" opacity="0.18" filter="url(#${id}-soft)"/>
    <rect x="0" y="-110" width="160" height="110" fill="${sky.wall}"/>
    <rect x="-14" y="-126" width="188" height="18" rx="3" fill="${PAL.brand}"/>
    <rect x="-14" y="-110" width="188" height="3" fill="${PAL.gold}"/>
    <rect x="16" y="-88" width="86" height="56" rx="3" fill="${night ? `url(#${id}-lit)` : `url(#${id}-glass)`}"/>
    <rect x="118" y="-88" width="28" height="88" rx="2" fill="${PAL.forest}"/>
    <circle cx="140" cy="-44" r="2.5" fill="${PAL.gold}"/>
    <!-- câmera -->
    <g transform="translate(150 -100)"><rect x="0" y="-6" width="22" height="10" rx="3" fill="${PAL.cream}" stroke="${PAL.brand}" stroke-width="2"/><circle cx="20" cy="-1" r="2.2" fill="${night ? '#F25C54' : PAL.brand}"/></g>
    <!-- placa -->
    <rect x="28" y="-24" width="62" height="14" rx="2" fill="${PAL.brand}"/><rect x="34" y="-19" width="50" height="4" rx="2" fill="${PAL.gold}"/>
    <!-- cancela -->
    <rect x="176" y="-36" width="12" height="36" fill="${PAL.brand}"/>
    <rect x="186" y="-32" width="150" height="8" rx="4" fill="${PAL.cream}" stroke="${PAL.brand}" stroke-width="1.5"/>
    <rect x="206" y="-32" width="14" height="8" fill="#C62828"/><rect x="240" y="-32" width="14" height="8" fill="#C62828"/><rect x="274" y="-32" width="14" height="8" fill="#C62828"/>
  </g>`;
}

function stars(W, H, r, n) {
  let out = '';
  for (let i = 0; i < n; i++) out += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(0.6 + r() * 1.3)}" fill="#F7F1E1" opacity="${f(0.3 + r() * 0.6)}"/>`;
  return out;
}

function finish(W, H, id, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}
  <rect width="${W}" height="${H}" fill="#000" opacity="0" filter="url(#${id}-grain)"/></svg>`;
}

// ---------- cenas ----------

/** Fachada: três torres, portaria com câmera e cancela, jardim. */
export function fachada({ W = 1600, H = 900, mood = 'dourado', seed = 11, litBoost = 0 } = {}) {
  const sky = SKIES[mood];
  const id = `f${mood}`;
  const r = rng(seed);
  const night = mood === 'noite';
  const groundY = H * 0.8;
  let b = defs(sky, id);
  b += skyAndSun(W, H, sky, id, W * 0.78, H * (night ? 0.16 : 0.34), night ? 26 : 60);
  if (night) b += stars(W, H * 0.5, r, 90);
  else b += clouds(W, r, '#FFFFFF', 7, H * 0.25);
  b += farCity(W, groundY - 40, r, sky.far);
  // torres
  b += tower({ x: W * 0.08, y: H * 0.2, w: W * 0.17, h: groundY - H * 0.2 - 30, floors: 14, cols: 4, sky, r, id, litBoost });
  b += tower({ x: W * 0.36, y: H * 0.06, w: W * 0.2, h: groundY - H * 0.06 - 30, floors: 18, cols: 5, sky, r, id, litBoost });
  b += tower({ x: W * 0.66, y: H * 0.28, w: W * 0.15, h: groundY - H * 0.28 - 30, floors: 11, cols: 4, sky, r, id, litBoost });
  // gramado e calçada
  b += `<path d="M 0 ${f(groundY - 34)} C ${f(W * 0.3)} ${f(groundY - 48)} ${f(W * 0.7)} ${f(groundY - 26)} ${W} ${f(groundY - 40)} L ${W} ${H} L 0 ${H} Z" fill="url(#${id}-ground)"/>`;
  b += `<path d="M ${f(W * 0.47)} ${f(groundY - 30)} L ${f(W * 0.53)} ${f(groundY - 30)} L ${f(W * 0.66)} ${H} L ${f(W * 0.34)} ${H} Z" fill="${PAL.stone}" opacity="0.92"/>`;
  b += `<rect x="0" y="${f(H * 0.93)}" width="${W}" height="${f(H * 0.07)}" fill="${PAL.cream}" opacity="0.9"/>`;
  b += `<rect x="0" y="${f(H * 0.93)}" width="${W}" height="4" fill="${PAL.gold}" opacity="0.8"/>`;
  b += gatehouse(W * 0.53, groundY + 40, 1.4, sky, id, night);
  b += hedge(W * 0.02, groundY - 10, W * 0.3, 36);
  b += hedge(W * 0.76, groundY - 6, W * 0.24, 34);
  // árvores e postes
  b += tree(W * 0.05, groundY + 10, 1.3, r, 'palm', 0);
  b += tree(W * 0.29, groundY + 4, 1.1, r, 'round', 1);
  b += tree(W * 0.335, groundY - 6, 0.9, r, 'cone', 2);
  b += tree(W * 0.88, groundY + 14, 1.35, r, 'round', 0);
  b += tree(W * 0.95, groundY + 30, 1.15, r, 'palm', 1);
  b += lamp(W * 0.44, groundY + 40, 1.1, night || mood === 'entardecer', id);
  b += lamp(W * 0.74, groundY + 46, 1.1, night || mood === 'entardecer', id);
  if (!night) b += `<rect width="${W}" height="${H}" fill="url(#${id}-shade)" opacity="0.6"/>`;
  return finish(W, H, id, b);
}

/** Piscina com deck, espreguiçadeiras, guarda-sóis e coqueiros. */
export function piscina({ W = 1200, H = 900, seed = 21 } = {}) {
  const sky = SKIES.dourado;
  const id = 'p';
  const r = rng(seed);
  let b = defs(sky, id);
  b += skyAndSun(W, H, sky, id, W * 0.18, H * 0.2, 46);
  b += clouds(W, r, '#fff', 5, H * 0.18);
  b += tower({ x: W * 0.52, y: H * 0.06, w: W * 0.3, h: H * 0.5, floors: 10, cols: 5, sky, r, id });
  b += tower({ x: W * 0.1, y: H * 0.2, w: W * 0.24, h: H * 0.36, floors: 7, cols: 4, sky, r, id });
  // deck
  b += `<rect x="0" y="${f(H * 0.55)}" width="${W}" height="${f(H * 0.45)}" fill="${PAL.stone}"/>`;
  for (let i = 0; i < 18; i++) b += `<rect x="0" y="${f(H * 0.55 + i * 22)}" width="${W}" height="1.5" fill="#C9B58C" opacity="0.6"/>`;
  // piscina em perspectiva
  b += `<path d="M ${f(W * 0.18)} ${f(H * 0.62)} L ${f(W * 0.86)} ${f(H * 0.62)} L ${f(W * 0.98)} ${f(H * 0.9)} L ${f(W * 0.04)} ${f(H * 0.9)} Z" fill="${PAL.cream}"/>`;
  b += `<path d="M ${f(W * 0.2)} ${f(H * 0.635)} L ${f(W * 0.84)} ${f(H * 0.635)} L ${f(W * 0.95)} ${f(H * 0.885)} L ${f(W * 0.07)} ${f(H * 0.885)} Z" fill="url(#${id}-water)"/>`;
  for (let i = 0; i < 26; i++) {
    const x = W * (0.12 + r() * 0.76);
    const y = H * (0.66 + r() * 0.2);
    const w = 30 + r() * 60;
    b += `<path d="M ${f(x)} ${f(y)} q ${f(w / 4)} -6 ${f(w / 2)} 0 t ${f(w / 2)} 0" stroke="#E8FFFD" stroke-width="2.4" fill="none" opacity="${f(0.35 + r() * 0.4)}"/>`;
  }
  // espreguiçadeiras e guarda-sóis
  const lounger = (x, y, s) => `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">
    <ellipse cx="40" cy="8" rx="60" ry="7" fill="#000" opacity="0.15"/>
    <path d="M 0 0 L 70 0 L 96 -28 L 104 -24 L 80 4 L 0 6 Z" fill="${PAL.cream}" stroke="${PAL.brand}" stroke-width="2"/>
    <rect x="6" y="-4" width="64" height="6" fill="${PAL.forest}"/><rect x="74" y="-22" width="20" height="6" transform="rotate(-48 84 -19)" fill="${PAL.forest}"/></g>`;
  const umbrella = (x, y, s, c) => `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">
    <rect x="-2" y="-120" width="4" height="120" fill="${PAL.brand}"/>
    <path d="M -80 -112 Q 0 -170 80 -112 Z" fill="${c}"/><path d="M -80 -112 Q -40 -100 0 -112 Q 40 -100 80 -112" fill="${PAL.cream}" opacity="0.8"/></g>`;
  b += umbrella(W * 0.1, H * 0.96, 1.1, PAL.forest) + lounger(W * 0.02, H * 0.97, 1.2);
  b += umbrella(W * 0.86, H * 0.97, 1.1, PAL.gold) + lounger(W * 0.74, H * 0.985, 1.2);
  b += tree(W * 0.02, H * 0.6, 1.4, r, 'palm', 0);
  b += tree(W * 0.95, H * 0.6, 1.5, r, 'palm', 1);
  return finish(W, H, id, b);
}

/** Salão de festas: janela panorâmica, mesa posta e pendentes. */
export function salao({ W = 1200, H = 900, seed = 31 } = {}) {
  const sky = SKIES.entardecer;
  const id = 'sl';
  const r = rng(seed);
  let b = defs(sky, id);
  b += `<rect width="${W}" height="${H}" fill="#F1E6D0"/>`;
  // janela
  b += `<g><clipPath id="sl-win"><rect x="${f(W * 0.08)}" y="${f(H * 0.1)}" width="${f(W * 0.84)}" height="${f(H * 0.46)}" rx="6"/></clipPath>
    <g clip-path="url(#sl-win)">${skyAndSun(W, H * 0.6, sky, id, W * 0.66, H * 0.42, 40)}${farCity(W, H * 0.56, r, sky.far)}
    ${tree(W * 0.2, H * 0.58, 1.1, r, 'round', 0)}${tree(W * 0.8, H * 0.6, 1.2, r, 'palm', 1)}</g>
    <rect x="${f(W * 0.08)}" y="${f(H * 0.1)}" width="${f(W * 0.84)}" height="${f(H * 0.46)}" rx="6" fill="none" stroke="${PAL.brand}" stroke-width="10"/>
    <rect x="${f(W * 0.36)}" y="${f(H * 0.1)}" width="8" height="${f(H * 0.46)}" fill="${PAL.brand}"/>
    <rect x="${f(W * 0.64)}" y="${f(H * 0.1)}" width="8" height="${f(H * 0.46)}" fill="${PAL.brand}"/></g>`;
  // piso
  b += `<rect x="0" y="${f(H * 0.62)}" width="${W}" height="${f(H * 0.38)}" fill="#B88A55"/>`;
  for (let i = 0; i < 14; i++) b += `<rect x="${f(i * (W / 14))}" y="${f(H * 0.62)}" width="2" height="${f(H * 0.38)}" fill="#9C7244" opacity="0.6"/>`;
  b += `<rect x="0" y="${f(H * 0.6)}" width="${W}" height="${f(H * 0.025)}" fill="${PAL.cream}"/>`;
  // pendentes
  for (let i = 0; i < 4; i++) {
    const x = W * (0.25 + i * 0.17);
    b += `<line x1="${f(x)}" y1="0" x2="${f(x)}" y2="${f(H * 0.3)}" stroke="${PAL.brand}" stroke-width="2"/>`;
    b += `<circle cx="${f(x)}" cy="${f(H * 0.34)}" r="40" fill="#FFE2A0" opacity="0.35" filter="url(#${id}-glow)"/>`;
    b += `<path d="M ${f(x - 30)} ${f(H * 0.34)} Q ${f(x)} ${f(H * 0.26)} ${f(x + 30)} ${f(H * 0.34)} Z" fill="${PAL.gold}"/>`;
  }
  // mesa longa
  b += `<ellipse cx="${f(W / 2)}" cy="${f(H * 0.86)}" rx="${f(W * 0.38)}" ry="22" fill="#000" opacity="0.2" filter="url(#${id}-soft)"/>`;
  b += `<rect x="${f(W * 0.14)}" y="${f(H * 0.7)}" width="${f(W * 0.72)}" height="24" rx="6" fill="${PAL.cream}" stroke="${PAL.brand}" stroke-width="3"/>`;
  b += `<rect x="${f(W * 0.18)}" y="${f(H * 0.725)}" width="12" height="${f(H * 0.12)}" fill="${PAL.brand}"/><rect x="${f(W * 0.81)}" y="${f(H * 0.725)}" width="12" height="${f(H * 0.12)}" fill="${PAL.brand}"/>`;
  for (let i = 0; i < 7; i++) {
    const x = W * (0.2 + i * 0.1);
    b += `<ellipse cx="${f(x)}" cy="${f(H * 0.7)}" rx="22" ry="6" fill="#fff" stroke="${PAL.gold}" stroke-width="2"/>`;
    b += `<path d="M ${f(x + 26)} ${f(H * 0.7)} l 4 -26 l 8 0 l 4 26 z" fill="#fff" opacity="0.85" stroke="${PAL.gold}" stroke-width="1.5"/>`;
  }
  // arranjo central
  b += `<rect x="${f(W * 0.48)}" y="${f(H * 0.64)}" width="${f(W * 0.04)}" height="${f(H * 0.06)}" rx="4" fill="${PAL.forest}"/>`;
  for (let i = 0; i < 7; i++) b += `<circle cx="${f(W * 0.47 + r() * W * 0.06)}" cy="${f(H * 0.62 + r() * 24)}" r="${f(8 + r() * 6)}" fill="${i % 2 ? PAL.gold : '#E7A6A0'}"/>`;
  // cadeiras
  for (let i = 0; i < 6; i++) {
    const x = W * (0.22 + i * 0.11);
    b += `<g transform="translate(${f(x)} ${f(H * 0.8)})"><rect x="-22" y="0" width="44" height="10" rx="3" fill="${PAL.forest}"/><rect x="-20" y="10" width="5" height="44" fill="${PAL.brand}"/><rect x="15" y="10" width="5" height="44" fill="${PAL.brand}"/></g>`;
  }
  return finish(W, H, id, b);
}

/** Playground: escorregador, balanço e piso emborrachado. */
export function playground({ W = 1200, H = 900, seed = 41 } = {}) {
  const sky = SKIES.dourado;
  const id = 'pg';
  const r = rng(seed);
  let b = defs(sky, id);
  b += skyAndSun(W, H, sky, id, W * 0.84, H * 0.18, 44);
  b += clouds(W, r, '#fff', 6, H * 0.2);
  b += tower({ x: W * 0.06, y: H * 0.1, w: W * 0.26, h: H * 0.46, floors: 9, cols: 4, sky, r, id });
  b += tower({ x: W * 0.62, y: H * 0.18, w: W * 0.22, h: H * 0.38, floors: 7, cols: 4, sky, r, id });
  b += `<rect x="0" y="${f(H * 0.56)}" width="${W}" height="${f(H * 0.44)}" fill="url(#${id}-ground)"/>`;
  b += `<ellipse cx="${f(W * 0.5)}" cy="${f(H * 0.8)}" rx="${f(W * 0.42)}" ry="${f(H * 0.15)}" fill="#D9A15B"/>`;
  b += `<ellipse cx="${f(W * 0.5)}" cy="${f(H * 0.8)}" rx="${f(W * 0.42)}" ry="${f(H * 0.15)}" fill="none" stroke="${PAL.cream}" stroke-width="8"/>`;
  // torre do escorregador
  b += `<g transform="translate(${f(W * 0.3)} ${f(H * 0.82)})">
    <rect x="0" y="-210" width="10" height="210" fill="${PAL.brand}"/><rect x="110" y="-210" width="10" height="210" fill="${PAL.brand}"/>
    <rect x="-6" y="-120" width="132" height="14" fill="${PAL.gold}"/>
    <path d="M -10 -210 L 60 -270 L 130 -210 Z" fill="${PAL.forest}"/>
    <path d="M 120 -112 C 200 -100 230 -20 300 -4 L 300 12 C 220 0 196 -80 120 -94 Z" fill="${PAL.gold}" stroke="${PAL.brand}" stroke-width="3"/>
    ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="-24" y="${-10 - i * 20}" width="24" height="5" fill="${PAL.cream}"/>`).join('')}
    <rect x="-28" y="-120" width="5" height="120" fill="${PAL.brand}"/></g>`;
  // balanço
  b += `<g transform="translate(${f(W * 0.62)} ${f(H * 0.84)})">
    <path d="M 0 0 L 40 -200 L 80 0 M 220 0 L 260 -200 L 300 0" stroke="${PAL.brand}" stroke-width="10" fill="none"/>
    <rect x="30" y="-206" width="240" height="12" rx="6" fill="${PAL.forest}"/>
    <line x1="90" y1="-196" x2="96" y2="-60" stroke="#6B4E2E" stroke-width="3"/><line x1="140" y1="-196" x2="134" y2="-60" stroke="#6B4E2E" stroke-width="3"/>
    <rect x="86" y="-62" width="54" height="9" rx="4" fill="${PAL.gold}"/>
    <line x1="170" y1="-196" x2="176" y2="-70" stroke="#6B4E2E" stroke-width="3"/><line x1="220" y1="-196" x2="214" y2="-70" stroke="#6B4E2E" stroke-width="3"/>
    <rect x="166" y="-72" width="54" height="9" rx="4" fill="${PAL.cream}" stroke="${PAL.brand}" stroke-width="1.5"/></g>`;
  b += tree(W * 0.06, H * 0.98, 1.4, r, 'round', 0);
  b += tree(W * 0.94, H * 0.96, 1.3, r, 'round', 1);
  b += hedge(W * 0.36, H * 0.55, W * 0.24, 24);
  return finish(W, H, id, b);
}

/** Academia: janelão, esteiras, banco e halteres. */
export function academia({ W = 1200, H = 900, seed = 51 } = {}) {
  const sky = SKIES.dourado;
  const id = 'ac';
  const r = rng(seed);
  let b = defs(sky, id);
  b += `<rect width="${W}" height="${H}" fill="#E7E2D6"/>`;
  b += `<clipPath id="ac-win"><rect x="${f(W * 0.05)}" y="${f(H * 0.08)}" width="${f(W * 0.9)}" height="${f(H * 0.44)}"/></clipPath>`;
  b += `<g clip-path="url(#ac-win)">${skyAndSun(W, H * 0.6, sky, id, W * 0.3, H * 0.3, 40)}${farCity(W, H * 0.52, r, sky.far)}${tree(W * 0.12, H * 0.54, 1.1, r, 'cone', 1)}${tree(W * 0.86, H * 0.55, 1.2, r, 'round', 0)}</g>`;
  for (let i = 0; i <= 5; i++) b += `<rect x="${f(W * 0.05 + i * W * 0.18 - 5)}" y="${f(H * 0.08)}" width="10" height="${f(H * 0.44)}" fill="${PAL.brand}"/>`;
  b += `<rect x="${f(W * 0.05)}" y="${f(H * 0.08)}" width="${f(W * 0.9)}" height="10" fill="${PAL.brand}"/>`;
  b += `<rect x="0" y="${f(H * 0.56)}" width="${W}" height="${f(H * 0.44)}" fill="#2B332E"/>`;
  for (let i = 0; i < 10; i++) b += `<rect x="0" y="${f(H * 0.56 + i * 40)}" width="${W}" height="1.5" fill="#000" opacity="0.25"/>`;
  b += `<rect x="0" y="${f(H * 0.54)}" width="${W}" height="${f(H * 0.025)}" fill="${PAL.gold}"/>`;
  const treadmill = (x, y) => `<g transform="translate(${f(x)} ${f(y)})">
    <ellipse cx="90" cy="6" rx="110" ry="9" fill="#000" opacity="0.35"/>
    <path d="M 0 0 L 170 0 L 180 -18 L 10 -18 Z" fill="#1A1F1C"/><rect x="14" y="-24" width="160" height="8" rx="3" fill="#3B4540"/>
    <rect x="160" y="-150" width="10" height="130" fill="#3B4540" transform="rotate(10 165 -20)"/>
    <rect x="150" y="-166" width="60" height="30" rx="4" fill="#1A1F1C"/><rect x="156" y="-161" width="48" height="18" rx="2" fill="#4CC28A" opacity="0.8"/></g>`;
  b += treadmill(W * 0.08, H * 0.8) + treadmill(W * 0.34, H * 0.8);
  // banco e rack
  b += `<g transform="translate(${f(W * 0.62)} ${f(H * 0.86)})">
    <ellipse cx="80" cy="4" rx="110" ry="8" fill="#000" opacity="0.35"/>
    <rect x="0" y="-48" width="170" height="20" rx="6" fill="${PAL.forest}"/><rect x="20" y="-30" width="10" height="30" fill="#3B4540"/><rect x="140" y="-30" width="10" height="30" fill="#3B4540"/>
    <rect x="180" y="-200" width="8" height="200" fill="#3B4540"/><rect x="270" y="-200" width="8" height="200" fill="#3B4540"/>
    ${[0, 1, 2].map((i) => `<rect x="176" y="${-60 - i * 50}" width="106" height="6" fill="#3B4540"/><rect x="${190 + i * 4}" y="${-80 - i * 50}" width="16" height="20" rx="3" fill="#1A1F1C"/><rect x="${250 - i * 4}" y="${-80 - i * 50}" width="16" height="20" rx="3" fill="#1A1F1C"/><rect x="200" y="${-72 - i * 50}" width="60" height="4" fill="${PAL.gold}"/>`).join('')}</g>`;
  b += `<g transform="translate(${f(W * 0.9)} ${f(H * 0.9)})"><circle cx="0" cy="-40" r="40" fill="${PAL.gold}" opacity="0.9"/><circle cx="0" cy="-40" r="16" fill="#2B332E"/></g>`;
  return finish(W, H, id, b);
}

/** Jardim: caminho sinuoso, pérgola, bancos e canteiros floridos. */
export function jardim({ W = 1200, H = 900, seed = 61 } = {}) {
  const sky = SKIES.entardecer;
  const id = 'jd';
  const r = rng(seed);
  let b = defs(sky, id);
  b += skyAndSun(W, H, sky, id, W * 0.5, H * 0.36, 52);
  b += clouds(W, r, '#FFE8C8', 5, H * 0.2);
  b += tower({ x: W * 0.12, y: H * 0.12, w: W * 0.2, h: H * 0.4, floors: 9, cols: 4, sky, r, id });
  b += tower({ x: W * 0.68, y: H * 0.06, w: W * 0.22, h: H * 0.46, floors: 11, cols: 4, sky, r, id });
  b += `<rect x="0" y="${f(H * 0.5)}" width="${W}" height="${f(H * 0.5)}" fill="url(#${id}-ground)"/>`;
  b += `<path d="M ${f(W * 0.46)} ${f(H * 0.5)} C ${f(W * 0.4)} ${f(H * 0.62)} ${f(W * 0.62)} ${f(H * 0.72)} ${f(W * 0.44)} ${H} L ${f(W * 0.7)} ${H} C ${f(W * 0.82)} ${f(H * 0.72)} ${f(W * 0.5)} ${f(H * 0.62)} ${f(W * 0.54)} ${f(H * 0.5)} Z" fill="${PAL.stone}"/>`;
  // pérgola
  b += `<g transform="translate(${f(W * 0.12)} ${f(H * 0.78)})">
    <rect x="0" y="-180" width="12" height="180" fill="${PAL.cream}"/><rect x="220" y="-180" width="12" height="180" fill="${PAL.cream}"/>
    ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${-20 + i * 40}" y="-196" width="12" height="18" fill="${PAL.cream}"/>`).join('')}
    <rect x="-24" y="-186" width="280" height="10" fill="${PAL.cream}"/>
    ${Array.from({ length: 18 }, () => `<circle cx="${f(-20 + r() * 270)}" cy="${f(-186 + r() * 30)}" r="${f(10 + r() * 10)}" fill="${r() < 0.5 ? PAL.leaf : PAL.leafLight}"/>`).join('')}
    ${Array.from({ length: 10 }, () => `<circle cx="${f(-10 + r() * 250)}" cy="${f(-176 + r() * 30)}" r="5" fill="#E7A6A0"/>`).join('')}
    <rect x="50" y="-60" width="130" height="12" rx="4" fill="#8A6239"/><rect x="50" y="-90" width="130" height="10" rx="4" fill="#8A6239"/>
    <rect x="60" y="-48" width="8" height="48" fill="${PAL.brand}"/><rect x="162" y="-48" width="8" height="48" fill="${PAL.brand}"/></g>`;
  // canteiros
  const bed = (x, y, w) => {
    let g = `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(w)}" ry="${f(w * 0.22)}" fill="${PAL.forest}"/>`;
    for (let i = 0; i < 26; i++) g += `<circle cx="${f(x - w * 0.9 + r() * w * 1.8)}" cy="${f(y - w * 0.15 + r() * w * 0.26)}" r="${f(4 + r() * 5)}" fill="${['#E7A6A0', PAL.goldLight, '#F7F1E1', '#C77DAA'][Math.floor(r() * 4)]}"/>`;
    return g;
  };
  b += bed(W * 0.84, H * 0.8, 150) + bed(W * 0.24, H * 0.94, 120) + bed(W * 0.82, H * 0.62, 90);
  b += tree(W * 0.98, H * 0.74, 1.4, r, 'round', 1);
  b += tree(W * 0.36, H * 0.6, 0.9, r, 'cone', 0);
  b += lamp(W * 0.62, H * 0.8, 1.2, true, id);
  return finish(W, H, id, b);
}

/** Portaria e controle de acesso: guarita, cancela, interfone e câmera. */
export function portaria({ W = 1200, H = 900, seed = 71 } = {}) {
  const sky = SKIES.noite;
  const id = 'pt';
  const r = rng(seed);
  let b = defs(sky, id);
  b += skyAndSun(W, H, sky, id, W * 0.82, H * 0.14, 24);
  b += stars(W, H * 0.45, r, 70);
  b += farCity(W, H * 0.6, r, sky.far);
  b += tower({ x: W * 0.06, y: H * 0.06, w: W * 0.26, h: H * 0.56, floors: 12, cols: 4, sky, r, id });
  b += `<rect x="0" y="${f(H * 0.62)}" width="${W}" height="${f(H * 0.38)}" fill="#2A322D"/>`;
  b += `<rect x="0" y="${f(H * 0.62)}" width="${W}" height="10" fill="${PAL.gold}" opacity="0.7"/>`;
  for (let i = 0; i < 8; i++) b += `<rect x="${f(i * W * 0.14)}" y="${f(H * 0.85)}" width="${f(W * 0.07)}" height="8" fill="${PAL.cream}" opacity="0.5"/>`;
  b += gatehouse(W * 0.38, H * 0.72, 1.6, sky, id, true);
  // feixe de luz
  b += `<path d="M ${f(W * 0.9)} ${f(H * 0.34)} L ${f(W * 0.7)} ${f(H * 0.92)} L ${f(W * 1.05)} ${f(H * 0.92)} Z" fill="#FFE2A0" opacity="0.12"/>`;
  b += lamp(W * 0.9, H * 0.72, 2.2, true, id);
  // interfone
  b += `<g transform="translate(${f(W * 0.3)} ${f(H * 0.74)})"><rect x="0" y="-120" width="12" height="120" fill="${PAL.brand}"/><rect x="-18" y="-160" width="48" height="58" rx="6" fill="#1A1F1C" stroke="${PAL.gold}" stroke-width="2"/><circle cx="6" cy="-140" r="7" fill="#4CC28A"/><rect x="-8" y="-124" width="28" height="12" rx="2" fill="#3B4540"/></g>`;
  b += tree(W * 0.03, H * 0.8, 1.3, r, 'palm', 0);
  return finish(W, H, id, b);
}

export const CENAS = {
  'condominio-fachada': () => fachada({ mood: 'dourado' }),
  'condominio-entardecer': () => fachada({ mood: 'entardecer', seed: 12 }),
  'condominio-noite': () => fachada({ mood: 'noite', seed: 13 }),
  'area-piscina': () => piscina(),
  'area-salao-de-festas': () => salao(),
  'area-playground': () => playground(),
  'area-academia': () => academia(),
  'area-jardim': () => jardim(),
  'area-portaria': () => portaria(),
};
