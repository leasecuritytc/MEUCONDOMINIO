/**
 * Gera as imagens e o vídeo ilustrativos de apps/web/public/ilustracoes.
 * Uso: node apps/web/scripts/ilustracoes/gerar.mjs  (precisa de Playwright/Chromium, ImageMagick e ffmpeg)
 * Tudo é desenho vetorial próprio (cenas.mjs): sem fotos de terceiros e sem pessoas.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { CENAS, fachada } from './cenas.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// Playwright pode estar instalado globalmente (não é dependência do app).
const { chromium } = createRequire(import.meta.url)('playwright');
const out = join(here, '../../public/ilustracoes');
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'ilustracoes-'));

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

for (const [name, draw] of Object.entries(CENAS)) {
  const svg = draw();
  const [, W, H] = svg.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
  await page.setViewportSize({ width: W, height: H });
  await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
  const png = join(tmp, `${name}.png`);
  await page.screenshot({ path: png });
  // WebP para o app (leve) e uma versão menor para miniaturas.
  execFileSync('convert', [png, '-quality', '82', join(out, `${name}.webp`)]);
  execFileSync('convert', [png, '-resize', '640x', '-quality', '78', join(out, `${name}-640.webp`)]);
  console.log('imagem', name);
}

// Vídeo: a fachada do dia para a noite, com zoom lento (10 s, 1280x720, sem áudio).
const FRAMES = 240; // 24 fps
const frames = join(tmp, 'frames');
mkdirSync(frames);
await page.setViewportSize({ width: 1280, height: 720 });
const day = fachada({ W: 1600, H: 900, mood: 'dourado', seed: 99 });
const dusk = fachada({ W: 1600, H: 900, mood: 'entardecer', seed: 99 });
const night = fachada({ W: 1600, H: 900, mood: 'noite', seed: 99, litBoost: 0.1 });
await page.setContent(`<html><body style="margin:0;overflow:hidden;background:#000">
  <div id="cam" style="position:relative;width:1280px;height:720px;transform-origin:62% 70%">
    ${[day, dusk, night].map((s, i) => `<div id="l${i}" style="position:absolute;inset:0;opacity:${i ? 0 : 1}">${s.replace('<svg ', '<svg style="width:1280px;height:720px" ')}</div>`).join('')}
  </div></body></html>`);
for (let i = 0; i < FRAMES; i++) {
  const t = i / (FRAMES - 1);
  const ease = (x) => x * x * (3 - 2 * x);
  const a = ease(Math.min(1, Math.max(0, (t - 0.15) / 0.35)));
  const b = ease(Math.min(1, Math.max(0, (t - 0.55) / 0.35)));
  await page.evaluate(
    ([a, b, z]) => {
      document.getElementById('l1').style.opacity = String(a);
      document.getElementById('l2').style.opacity = String(b);
      document.getElementById('cam').style.transform = `scale(${z})`;
    },
    [a, b, 1 + 0.08 * ease(t)],
  );
  await page.screenshot({ path: join(frames, `${String(i).padStart(4, '0')}.png`) });
}
await browser.close();

const input = ['-y', '-framerate', '24', '-i', join(frames, '%04d.png')];
execFileSync('ffmpeg', [...input, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'slow', '-movflags', '+faststart', join(out, 'condominio-ilustrativo.mp4')], { stdio: 'ignore' });
execFileSync('ffmpeg', [...input, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '38', '-row-mt', '1', join(out, 'condominio-ilustrativo.webm')], { stdio: 'ignore' });
execFileSync('convert', [join(frames, '0000.png'), '-quality', '80', join(out, 'condominio-ilustrativo-capa.webp')]);
writeFileSync(
  join(out, 'LEIA-ME.md'),
  `# Ilustrações\n\nDesenhos vetoriais próprios da SECURITY3C, gerados por \`apps/web/scripts/ilustracoes/gerar.mjs\`.\nNão são fotos reais de nenhum condomínio e não mostram pessoas. Na interface aparecem sempre com o selo "Imagem ilustrativa".\nArquivos: ${readdirSync(out).filter((n) => n !== 'LEIA-ME.md').sort().join(', ')}.\n`,
);
rmSync(tmp, { recursive: true, force: true });
console.log('pronto:', out);
