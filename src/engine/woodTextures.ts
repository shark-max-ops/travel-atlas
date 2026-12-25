/**
 * Procedural organic hardwood texture bakery.
 * Generates seamless White Oak, American Black Walnut (both horizontal & 90°-rotated vertical grain),
 * and a sunlit wide-plank light oak tabletop texture using warped fBm noise, cathedral grain rings,
 * medullary rays, and realistic open timber pores — zero mechanical CSS stripes.
 */

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let val = 0;
  let amp = 0.52;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += smoothNoise(x * freq, y * freq, seed + i * 31) * amp;
    norm += amp;
    freq *= 2.04;
    amp *= 0.48;
  }
  return val / norm;
}

interface WoodSpeciesSpec {
  baseRgb: [number, number, number];
  darkRgb: [number, number, number];
  highlightRgb: [number, number, number];
  poreRgb: [number, number, number];
  ringFreq: number;
  warpAmt: number;
  poreThreshold: number;
  medullaryRays: boolean;
  seed: number;
}

const SPECIES: Record<'oak' | 'walnut', WoodSpeciesSpec> = {
  // Natural White Oak: warm honey-oat timber, distinct open pores & fine medullary flecks
  oak: {
    baseRgb: [198, 165, 124],
    darkRgb: [152, 118, 80],
    highlightRgb: [222, 194, 156],
    poreRgb: [112, 82, 52],
    ringFreq: 0.24,
    warpAmt: 5.2,
    poreThreshold: 0.82,
    medullaryRays: true,
    seed: 17,
  },
  // American Black Walnut: rich chocolate-espresso waves with warm smoky umber sheen
  walnut: {
    baseRgb: [96, 68, 49],
    darkRgb: [54, 36, 25],
    highlightRgb: [128, 94, 68],
    poreRgb: [36, 23, 15],
    ringFreq: 0.19,
    warpAmt: 7.4,
    poreThreshold: 0.86,
    medullaryRays: false,
    seed: 43,
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function bakeHorizontalTimber(species: 'oak' | 'walnut', width = 640, height = 128): HTMLCanvasElement {
  const spec = SPECIES[species];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const data = img.data;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Gentle longitudinal fiber flow with subtle cathedral arch wave
      const nx = x * 0.0085;
      const ny = y * 0.055;
      const warp = fbm(nx, ny * 0.45, spec.seed, 4);
      const fine = fbm(x * 0.032, y * 0.38, spec.seed + 101, 3);

      // Growth ring oscillation (asymmetric saw-like falloff like real springwood/latewood)
      const ringPhase = (y * spec.ringFreq + warp * spec.warpAmt + Math.sin(x * 0.006 + spec.seed) * 1.6);
      const frac = ringPhase - Math.floor(ringPhase);
      const ringDarkness = Math.pow(Math.sin(frac * Math.PI), 2.3);

      // Broad natural heartwood tonal shift along the board
      const tonalWave = fbm(x * 0.004, y * 0.018, spec.seed + 211, 2);

      // Elongated open vascular pores along grain
      const poreNoise = smoothNoise(x * 0.09, y * 1.15, spec.seed + 307);
      const poreDetail = smoothNoise(x * 0.24, y * 0.95, spec.seed + 409);
      const isPore = poreNoise * poreDetail > spec.poreThreshold * 0.72;

      // Subtle pale oak medullary ray silk flecks
      let rayBoost = 0;
      if (spec.medullaryRays) {
        const rayN = smoothNoise(x * 0.055, y * 0.22, spec.seed + 521);
        if (rayN > 0.78) rayBoost = (rayN - 0.78) * 1.4;
      }

      const mixDark = Math.min(1, ringDarkness * 0.62 + (1 - fine) * 0.24);
      const mixLight = Math.max(0, (tonalWave - 0.46) * 0.85 + rayBoost);

      let r = lerp(spec.baseRgb[0], spec.darkRgb[0], mixDark);
      let g = lerp(spec.baseRgb[1], spec.darkRgb[1], mixDark);
      let b = lerp(spec.baseRgb[2], spec.darkRgb[2], mixDark);

      r = lerp(r, spec.highlightRgb[0], Math.min(0.65, mixLight));
      g = lerp(g, spec.highlightRgb[1], Math.min(0.65, mixLight));
      b = lerp(b, spec.highlightRgb[2], Math.min(0.65, mixLight));

      if (isPore) {
        r = lerp(r, spec.poreRgb[0], 0.46);
        g = lerp(g, spec.poreRgb[1], 0.46);
        b = lerp(b, spec.poreRgb[2], 0.46);
      }

      // Micro satin matte grain variation
      const micro = (hash2(x, y, spec.seed + 701) - 0.5) * 6;
      const idx = (y * width + x) * 4;
      data[idx] = clampByte(r + micro);
      data[idx + 1] = clampByte(g + micro);
      data[idx + 2] = clampByte(b + micro);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function rotate90Canvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const dst = document.createElement('canvas');
  dst.width = src.height;
  dst.height = src.width;
  const ctx = dst.getContext('2d')!;
  ctx.translate(dst.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(src, 0, 0);
  return dst;
}

/** Sunlit minimalist Japanese wide-plank white oak desk surface */
function bakeLightOakDesk(width = 720, height = 420): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const data = img.data;

  const plankHeight = height / 3;
  const plankOffsets = [0, 217, 463];
  const plankTint = [0, -3.5, 2.2];

  for (let y = 0; y < height; y++) {
    const plankIdx = Math.min(2, Math.floor(y / plankHeight));
    const localY = y - plankIdx * plankHeight;
    const seamDist = Math.min(localY, plankHeight - localY);
    const seamShade = seamDist < 1.5 ? 0.962 : seamDist < 3 ? 0.988 : 1;

    for (let x = 0; x < width; x++) {
      const sx = x + plankOffsets[plankIdx];
      const warp = fbm(sx * 0.0055, y * 0.025, 91 + plankIdx * 19, 3);
      const ring = Math.sin((localY * 0.12 + warp * 4.2) * Math.PI);
      const fiber = Math.pow((ring + 1) * 0.5, 1.8);
      const pore = smoothNoise(sx * 0.075, y * 0.72, 155 + plankIdx * 13);

      const baseR = 236 + plankTint[plankIdx];
      const baseG = 228 + plankTint[plankIdx] * 0.9;
      const baseB = 214 + plankTint[plankIdx] * 0.8;

      const delta = (fiber - 0.5) * 9.5 - (pore > 0.84 ? 5.5 : 0);
      const micro = (hash2(x, y, 601) - 0.5) * 2.6;

      const idx = (y * width + x) * 4;
      data[idx] = clampByte((baseR + delta + micro) * seamShade);
      data[idx + 1] = clampByte((baseG + delta * 0.92 + micro) * seamShade);
      data[idx + 2] = clampByte((baseB + delta * 0.82 + micro) * seamShade);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

let baked = false;

export function installProceduralWoodTextures(): void {
  if (baked || typeof document === 'undefined') return;
  baked = true;

  const oakH = bakeHorizontalTimber('oak', 640, 128);
  const oakV = rotate90Canvas(oakH);

  const walnutH = bakeHorizontalTimber('walnut', 640, 128);
  const walnutV = rotate90Canvas(walnutH);

  const desk = bakeLightOakDesk(720, 420);

  const root = document.documentElement.style;
  root.setProperty('--wood-oak-h', `url("${oakH.toDataURL('image/jpeg', 0.92)}")`);
  root.setProperty('--wood-oak-v', `url("${oakV.toDataURL('image/jpeg', 0.92)}")`);
  root.setProperty('--wood-walnut-h', `url("${walnutH.toDataURL('image/jpeg', 0.92)}")`);
  root.setProperty('--wood-walnut-v', `url("${walnutV.toDataURL('image/jpeg', 0.92)}")`);
  root.setProperty('--wood-desk-tex', `url("${desk.toDataURL('image/jpeg', 0.9)}")`);
}
