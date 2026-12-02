/**
 * Renders the static layers for the Pourly promo video (1920x1080):
 *   - per-scene background (brand gradient, glow, bubbles, card shadow) and text overlay PNGs
 *   - rounded-corner alpha masks + glass rims for the phone-screen cards
 *   - intro and end-card PNG frame sequences (icon pop, wordmark, tagline)
 * Uses sharp + opentype.js from the Pourly repo's node_modules (absolute path).
 *
 * Usage: node make-layers.mjs <outDir>
 */
import { Buffer } from 'node:buffer';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(join(REPO, 'package.json'));
const sharp = require('sharp');
const opentype = require('opentype.js');

const OUT = process.argv[2] ?? join(process.cwd(), 'work', 'layers');
mkdirSync(OUT, { recursive: true });

const W = 1920;
const H = 1080;
const FPS = 30;
const ACCENT = '#2EC4FF';
const GOLD = '#FFC83D';
const FONTS = join(REPO, 'node_modules', '@expo-google-fonts');
const loadFont = (p) => {
  const b = readFileSync(join(FONTS, p));
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const brand = loadFont('grandstander/800ExtraBold/Grandstander_800ExtraBold.ttf');
const sans = loadFont('dm-sans/500Medium/DMSans_500Medium.ttf');
const sansBold = loadFont('dm-sans/700Bold/DMSans_700Bold.ttf');

const fmt = (v) => Number(v.toFixed(2));

/** Scene definitions — must match build-promo.sh. */
const CARD = { w: 474, h: 980, r: 40 };
const CARD_DAILY = { w: 592, h: 900, r: 40 };
export const SCENES = [
  { id: 's1', side: 'right', glow: '#2EC4FF', head: 'Sort every\n*color*', sub: 'Tap, pour, relax.', card: CARD },
  { id: 's3', side: 'left', glow: '#B05CFF', head: 'Gets satisfyingly\n*tricky*', sub: 'Up to 14 colors', card: CARD },
  { id: 's2', side: 'right', glow: '#FF9F6B', head: 'Earn\n*3 stars*', sub: '', card: CARD },
  { id: 's5', side: 'left', glow: '#E879F9', head: 'Beautiful *themes*\nto unlock', sub: '', card: CARD },
  { id: 's4', side: 'right', glow: '#FF9F6B', head: '*300+ levels*\nto master', sub: '', card: CARD },
  { id: 's6', side: 'left', glow: '#2EC4FF', head: 'A new puzzle\n*every day*', sub: '', card: CARD_DAILY },
];

/** Card centre x for each side, text column centre is mirrored. */
const CARD_CX = { right: 1330, left: 590 };
const TEXT_MAX_W = 740;
/** Text column centre: the middle of the free space beside the card. */
const textCx = (scene) => {
  const { x, w } = cardBox(scene);
  return scene.side === 'right' ? x / 2 + 20 : (x + w + W) / 2 - 20;
};

export const cardBox = (scene) => {
  const { w, h } = scene.card;
  const x = Math.round(CARD_CX[scene.side] - w / 2);
  const y = Math.round((H - h) / 2);
  return { x, y, w, h };
};

const measure = (font, text, size) => {
  const glyphs = [...text].map((c) => font.charToGlyph(c));
  const unit = size / font.unitsPerEm;
  return glyphs.reduce((acc, g, i) => {
    const n = glyphs[i + 1];
    return acc + g.advanceWidth * unit + (n ? font.getKerningValue(g, n) * unit : 0);
  }, 0);
};

const pathData = ({ commands }) =>
  commands
    .map((c) => {
      if (c.type === 'Z') return 'Z';
      if (c.type === 'Q') return `Q${fmt(c.x1)} ${fmt(c.y1)} ${fmt(c.x)} ${fmt(c.y)}`;
      if (c.type === 'C') return `C${fmt(c.x1)} ${fmt(c.y1)} ${fmt(c.x2)} ${fmt(c.y2)} ${fmt(c.x)} ${fmt(c.y)}`;
      return `${c.type}${fmt(c.x)} ${fmt(c.y)}`;
    })
    .join('');

const glyphPaths = (font, text, x, baseline, size, tracking = 0) => {
  const glyphs = [...text].map((c) => font.charToGlyph(c));
  const unit = size / font.unitsPerEm;
  let pen = x;
  return glyphs
    .map((g, i) => {
      const d = pathData(g.getPath(pen, baseline, size));
      const n = glyphs[i + 1];
      pen += g.advanceWidth * unit + (n ? font.getKerningValue(g, n) * unit : 0) + tracking;
      return d;
    })
    .join(' ');
};

/** Centred line around cx with *accent* runs → { plain, accent, width }. */
const centredLine = (font, line, cx, baseline, size) => {
  const runs = line.split('*').map((text, i) => ({ text, accent: i % 2 === 1 }));
  const total = measure(font, runs.map((r) => r.text).join(''), size);
  let x = cx - total / 2;
  const plain = [];
  const accent = [];
  for (const r of runs) {
    if (!r.text) continue;
    (r.accent ? accent : plain).push(glyphPaths(font, r.text, x, baseline, size));
    x += measure(font, r.text, size);
  }
  return { plain: plain.join(' '), accent: accent.join(' '), width: total, left: cx - total / 2 };
};

const sparkle = (x, y, r, color, opacity = 1) => {
  const k = r * 0.22;
  return `<path d="M${fmt(x)} ${fmt(y - r)} Q${fmt(x + k)} ${fmt(y - k)} ${fmt(x + r)} ${fmt(y)} Q${fmt(x + k)} ${fmt(y + k)} ${fmt(x)} ${fmt(y + r)} Q${fmt(x - k)} ${fmt(y + k)} ${fmt(x - r)} ${fmt(y)} Q${fmt(x - k)} ${fmt(y - k)} ${fmt(x)} ${fmt(y - r)} Z" fill="${color}" fill-opacity="${opacity}"/>`;
};

const rng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Glass bubbles, kept away from the card and the text column. */
const bubbles = (seed, avoid = []) => {
  const random = rng(seed);
  const out = [];
  let tries = 0;
  while (out.length < 18 && tries < 400) {
    tries += 1;
    const x = random() * W;
    const y = 60 + random() * (H - 120);
    const r = 6 + random() * 20;
    if (avoid.some((b) => x > b.x - r - 30 && x < b.x + b.w + r + 30 && y > b.y - r - 30 && y < b.y + b.h + r + 30)) continue;
    const o = 0.1 + random() * 0.16;
    out.push(
      `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(r)}" fill="#BFE6FF" fill-opacity="${fmt(o * 0.35)}" stroke="#DFF4FF" stroke-opacity="${fmt(o * 1.6)}" stroke-width="${fmt(Math.max(1.5, r / 9))}"/>` +
        `<circle cx="${fmt(x - r * 0.35)}" cy="${fmt(y - r * 0.35)}" r="${fmt(r * 0.22)}" fill="#FFFFFF" fill-opacity="${fmt(o * 2)}"/>`,
    );
  }
  return out.join('');
};

const bokeh = (seed) => {
  const random = rng(seed * 7 + 3);
  const out = [];
  for (let i = 0; i < 12; i += 1) {
    out.push(
      `<circle cx="${fmt(random() * W)}" cy="${fmt(random() * H)}" r="${fmt(40 + random() * 90)}" fill="#BFE6FF" fill-opacity="${fmt(0.02 + random() * 0.035)}"/>`,
    );
  }
  return out.join('');
};

const defs = (glow, glowCx, glowCy, glowR) => `
  <linearGradient id="bg" x1="0" y1="0" x2="0.35" y2="1">
    <stop offset="0" stop-color="#0A1424"/>
    <stop offset="0.4" stop-color="#0E1A2B"/>
    <stop offset="0.75" stop-color="#16294A"/>
    <stop offset="1" stop-color="#1D3A63"/>
  </linearGradient>
  <radialGradient id="topglow" gradientUnits="userSpaceOnUse" cx="${W / 2}" cy="-80" r="900">
    <stop offset="0" stop-color="${ACCENT}" stop-opacity="0.16"/>
    <stop offset="1" stop-color="${ACCENT}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${fmt(glowCx)}" cy="${fmt(glowCy)}" r="${fmt(glowR)}">
    <stop offset="0" stop-color="${glow}" stop-opacity="0.34"/>
    <stop offset="0.55" stop-color="${glow}" stop-opacity="0.08"/>
    <stop offset="1" stop-color="${glow}" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="ray" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.05"/>
    <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="accentFill" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#7FE3FF"/>
    <stop offset="1" stop-color="#1AA7F2"/>
  </linearGradient>
  <linearGradient id="headFill" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/>
    <stop offset="1" stop-color="#E4F1FF"/>
  </linearGradient>
  <linearGradient id="pillFill" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#5AD6FF"/>
    <stop offset="1" stop-color="#1AA7F2"/>
  </linearGradient>
  <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="16"/></filter>
  <filter id="textshadow" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="7"/></filter>
  <filter id="shadow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="30"/></filter>`;

const wave = (glow) => `
  <path d="M0 930 C 380 870 700 990 1080 930 S 1650 880 1920 910 L1920 1080 L0 1080 Z" fill="${glow}" fill-opacity="0.08"/>
  <path d="M0 990 C 420 950 820 1040 1240 990 S 1760 960 1920 980 L1920 1080 L0 1080 Z" fill="${ACCENT}" fill-opacity="0.08"/>`;

const backgroundSvg = ({ glow, seed, glowCx, glowCy, glowR, avoid = [], shadowBox = null, shadowR = 40 }) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>${defs(glow, glowCx, glowCy, glowR)}</defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <path d="M520 -40 L680 -40 L380 1080 L120 1080 Z" fill="url(#ray)"/>
  <path d="M1300 -40 L1400 -40 L1760 1080 L1560 1080 Z" fill="url(#ray)"/>
  <rect width="${W}" height="${H}" fill="url(#topglow)"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <g filter="url(#blur)">${bokeh(seed)}</g>
  ${wave(glow)}
  ${bubbles(seed + 11, avoid)}
  ${
    shadowBox
      ? `<rect x="${shadowBox.x}" y="${shadowBox.y + 24}" width="${shadowBox.w}" height="${shadowBox.h}" rx="${shadowR}" fill="#01060E" fill-opacity="0.8" filter="url(#shadow)"/>`
      : ''
  }
</svg>`;

/** Headline + subline + sparkles in the text column, on a transparent canvas. */
const textSvg = (scene) => {
  const cx = textCx(scene);
  const lines = scene.head.split('\n');
  const widest = Math.max(...lines.map((l) => measure(brand, l.replaceAll('*', ''), 100)));
  const size = Math.min(112, Math.floor((TEXT_MAX_W / widest) * 100));
  const gap = size * 1.1;
  const subSize = 44;
  const blockH = (lines.length - 1) * gap + size * 0.75 + (scene.sub ? 30 + subSize : 0);
  const top = H / 2 - blockH / 2 + size * 0.75 - 10;
  const head = lines.map((l, i) => centredLine(brand, l, cx, top + i * gap, size));
  const subBaseline = top + (lines.length - 1) * gap + 30 + subSize + 14;
  const sub = scene.sub ? centredLine(sans, scene.sub, cx, subBaseline, subSize) : null;
  const first = head[0];
  const nearY = top - size * 0.45;
  const sparkles = [
    sparkle(first.left - 46, nearY, 18, GOLD),
    sparkle(first.left - 18, nearY + 42, 7, '#FFFFFF', 0.8),
    sparkle(first.left + first.width + 44, nearY + 30, 15, GOLD),
    sparkle(first.left + first.width + 22, nearY - 8, 6, '#FFFFFF', 0.75),
  ].join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>${defs('#000', 0, 0, 1)}</defs>
    <g filter="url(#textshadow)" fill="#020812" fill-opacity="0.55" transform="translate(0 6)">
      ${head.map((l) => `<path d="${l.plain} ${l.accent}"/>`).join('')}
    </g>
    ${head.map((l) => `<path d="${l.plain}" fill="url(#headFill)"/><path d="${l.accent}" fill="url(#accentFill)"/>`).join('')}
    ${sub ? `<path d="${sub.plain}" fill="#B9C8DD"/>` : ''}
    ${sparkles}
  </svg>`;
};

const maskSvg = (w, h, r) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#000"/><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></svg>`;
const rimSvg = (w, h, r) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="1.5" y="1.5" width="${w - 3}" height="${h - 3}" rx="${r - 1.5}" fill="none" stroke="#FFFFFF" stroke-opacity="0.2" stroke-width="3"/></svg>`;

const png = (svg, file, opts = {}) => {
  let img = sharp(Buffer.from(svg));
  if (opts.flatten) img = img.flatten({ background: '#0E1A2B' }).removeAlpha();
  if (opts.gray) img = img.flatten({ background: '#000' }).greyscale().removeAlpha();
  return img.png().toFile(join(OUT, file));
};

// ---------- scene layers ----------
const layout = {};
for (const [i, scene] of SCENES.entries()) {
  const box = cardBox(scene);
  const { r } = scene.card;
  const textBox = { x: textCx(scene) - TEXT_MAX_W / 2 - 40, y: 250, w: TEXT_MAX_W + 80, h: 580 };
  await png(
    backgroundSvg({
      glow: scene.glow,
      seed: i + 1,
      glowCx: box.x + box.w / 2,
      glowCy: H / 2,
      glowR: 720,
      avoid: [box, textBox],
      shadowBox: box,
      shadowR: r,
    }),
    `bg_${scene.id}.png`,
    { flatten: true },
  );
  await png(textSvg(scene), `text_${scene.id}.png`);
  await png(maskSvg(box.w, box.h, r), `mask_${scene.id}.png`, { gray: true });
  await png(rimSvg(box.w, box.h, r), `rim_${scene.id}.png`);
  layout[scene.id] = box;
}
writeFileSync(join(OUT, 'layout.json'), JSON.stringify(layout, null, 2));

// ---------- intro / end card sequences ----------
const clamp = (v) => Math.max(0, Math.min(1, v));
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

const ICON = 300;
const iconRadius = Math.round(ICON * 0.23);
const iconBase = await sharp(join(REPO, 'assets', 'images', 'icon.png'))
  .resize(ICON, ICON, { kernel: 'lanczos3' })
  .ensureAlpha()
  .composite([
    { input: Buffer.from(maskSvg(ICON, ICON, iconRadius).replace('<rect width="300" height="300" fill="#000"/>', '')), blend: 'dest-in' },
    { input: Buffer.from(rimSvg(ICON, ICON, iconRadius)), blend: 'over' },
  ])
  .png()
  .toBuffer();

const cardBg = (seed) =>
  sharp(
    Buffer.from(
      backgroundSvg({
        glow: ACCENT,
        seed,
        glowCx: W / 2,
        glowCy: 400,
        glowR: 760,
        avoid: [{ x: 560, y: 140, w: 800, h: 800 }],
      }),
    ),
  )
    .flatten({ background: '#0E1A2B' })
    .removeAlpha()
    .png()
    .toBuffer();

/** Icon shadow (static) drawn under the icon. */
const iconShadow = (cx, cy, size, opacity) =>
  `<rect x="${fmt(cx - size / 2)}" y="${fmt(cy - size / 2 + 22)}" width="${fmt(size)}" height="${fmt(size)}" rx="${fmt(size * 0.23)}" fill="#01060E" fill-opacity="${fmt(0.75 * opacity)}" filter="url(#shadow)"/>`;

const wordmark = (cx, baseline, size) => {
  const total = measure(brand, 'Pourly', size);
  const x = cx - total / 2;
  const pour = glyphPaths(brand, 'Pour', x, baseline, size);
  const ly = glyphPaths(brand, 'ly', x + measure(brand, 'Pour', size), baseline, size);
  return { pour, ly, width: total, left: x };
};

const renderSequence = async ({ prefix, frames, seed, tagline, pill }) => {
  const bg = await cardBg(seed);
  const ICON_CY = 330;
  const WM_BASE = 680;
  const TAG_BASE = 778;
  for (let f = 0; f < frames; f += 1) {
    const t = f / FPS;
    const pi = clamp((t - 0.1) / 0.55);
    const iconScale = pi <= 0 ? 0.001 : 0.55 + 0.45 * easeOutBack(pi);
    const iconOp = clamp(pi * 2.5);
    const pw = easeOutCubic(clamp((t - 0.45) / 0.55));
    const pt = easeOutCubic(clamp((t - 0.8) / 0.55));
    const wm = wordmark(W / 2, WM_BASE + (1 - pw) * 40, 150);
    let tagSvg = '';
    if (pill) {
      const size = 44;
      const tw = measure(sansBold, tagline, size);
      const ph = 92;
      const pw2 = tw + 110;
      const py = TAG_BASE - 26 + (1 - pt) * 30;
      const tx = W / 2 - tw / 2;
      tagSvg = `<g opacity="${fmt(pt)}">
        <rect x="${fmt(W / 2 - pw2 / 2)}" y="${fmt(py + 14)}" width="${fmt(pw2)}" height="${ph}" rx="${ph / 2}" fill="#01060E" fill-opacity="0.5" filter="url(#textshadow)"/>
        <rect x="${fmt(W / 2 - pw2 / 2)}" y="${fmt(py)}" width="${fmt(pw2)}" height="${ph}" rx="${ph / 2}" fill="url(#pillFill)"/>
        <path d="${glyphPaths(sansBold, tagline, tx, py + ph / 2 + size * 0.36, size)}" fill="#06213A"/>
      </g>`;
    } else {
      const size = 48;
      const tracking = 6;
      const tw = measure(sans, tagline, size) + tracking * (tagline.length - 1);
      tagSvg = `<path opacity="${fmt(pt)}" d="${glyphPaths(sans, tagline, W / 2 - tw / 2, TAG_BASE + (1 - pt) * 24, size, tracking)}" fill="#B9C8DD"/>`;
    }
    const sparkles =
      pw > 0
        ? `<g opacity="${fmt(pw)}">${sparkle(wm.left - 50, WM_BASE - 120, 20, GOLD)}${sparkle(wm.left - 18, WM_BASE - 72, 8, '#FFFFFF', 0.8)}${sparkle(wm.left + wm.width + 48, WM_BASE - 96, 16, GOLD)}${sparkle(wm.left + wm.width + 22, WM_BASE - 138, 7, '#FFFFFF', 0.75)}</g>`
        : '';
    const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <defs>${defs('#000', 0, 0, 1)}</defs>
      ${iconOp > 0 ? iconShadow(W / 2, ICON_CY, ICON * iconScale, iconOp) : ''}
      <g opacity="${fmt(pw)}">
        <g filter="url(#textshadow)" fill="#020812" fill-opacity="0.55" transform="translate(0 7)"><path d="${wm.pour} ${wm.ly}"/></g>
        <path d="${wm.pour}" fill="url(#headFill)"/><path d="${wm.ly}" fill="url(#accentFill)"/>
      </g>
      ${sparkles}
      ${tagSvg}
    </svg>`;
    const layers = [{ input: Buffer.from(overlay), left: 0, top: 0 }];
    if (iconOp > 0) {
      const s = Math.max(2, Math.round(ICON * iconScale));
      const icon = await sharp(iconBase)
        .resize(s, s, { kernel: 'lanczos3' })
        .linear([1, 1, 1, iconOp], [0, 0, 0, 0])
        .png()
        .toBuffer();
      layers.push({ input: icon, left: Math.round(W / 2 - s / 2), top: Math.round(ICON_CY - s / 2) });
    }
    await sharp(bg)
      .composite(layers)
      .removeAlpha()
      .png({ compressionLevel: 1 })
      .toFile(join(OUT, `${prefix}_${String(f).padStart(3, '0')}.png`));
  }
};

await renderSequence({ prefix: 'intro', frames: Number(process.env.INTRO_FRAMES ?? 84), seed: 21, tagline: 'Water Sort Puzzle', pill: false });
await renderSequence({ prefix: 'outro', frames: Number(process.env.OUTRO_FRAMES ?? 114), seed: 33, tagline: 'Free on Google Play', pill: true });
console.log('layers written to', OUT);
