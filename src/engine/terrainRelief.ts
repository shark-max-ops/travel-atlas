import * as d3Geo from 'd3-geo';
import type { Feature, Geometry } from 'geojson';
import type { RegionFeature } from './geoLoader';

/**
 * Deterministic 2D hash & smooth value noise for offline cartographic relief shading.
 * Zero external assets or network requests required.
 */
function hash3(ix: number, iy: number, iz: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(iz, 2147483647);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise3D(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return nxy0 + (nxy1 - nxy0) * uz;
}

function fbm3D(x: number, y: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise3D(x * freq, y * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return sum / norm;
}

function ridgedFbm3D(x: number, y: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise3D(x * freq, y * freq, z * freq) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.12;
  }
  return sum / norm;
}

function hash2(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

function ridgedFbm2D(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise2D(x * freq, y * freq) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.1;
  }
  return sum / norm;
}

interface MountainBelt {
  lon: number;
  lat: number;
  rx: number; // semi-axis along rotated X (degrees)
  ry: number; // semi-axis along rotated Y (degrees)
  rot: number; // radians
  weight: number;
}

/**
 * Macro physical geography belts so procedural hillshade & 3D bump maps
 * echo real-world topography (Himalayas, Tibet, Andes, Rockies, Alps, Tianshan, etc.).
 */
const GLOBAL_MOUNTAIN_BELTS: MountainBelt[] = [
  // Tibetan Plateau & Himalayas
  { lon: 88, lat: 33.2, rx: 14, ry: 6.2, rot: -0.14, weight: 1.0 },
  { lon: 84, lat: 28.8, rx: 12, ry: 2.8, rot: -0.26, weight: 0.95 },
  // Hengduan & Yunnan-Guizhou
  { lon: 100.5, lat: 28.0, rx: 4.5, ry: 6.5, rot: 0.25, weight: 0.78 },
  { lon: 106.0, lat: 26.8, rx: 5.5, ry: 3.2, rot: 0.1, weight: 0.45 },
  // Tianshan / Pamir / Kunlun / Qilian / Altai
  { lon: 73.5, lat: 38.2, rx: 6.5, ry: 4.2, rot: 0.2, weight: 0.88 },
  { lon: 83.5, lat: 42.4, rx: 11.5, ry: 2.6, rot: 0.08, weight: 0.72 },
  { lon: 98.0, lat: 38.6, rx: 7.0, ry: 2.2, rot: -0.35, weight: 0.62 },
  { lon: 90.0, lat: 47.5, rx: 7.5, ry: 2.8, rot: -0.38, weight: 0.54 },
  // Qinling / Loess / Taihang / Greater Khingan / Changbai / Wuyi / Nanling / Taiwan
  { lon: 108.5, lat: 34.0, rx: 6.2, ry: 2.2, rot: 0.05, weight: 0.52 },
  { lon: 113.4, lat: 37.6, rx: 2.4, ry: 5.2, rot: 0.28, weight: 0.46 },
  { lon: 120.5, lat: 47.2, rx: 3.0, ry: 6.8, rot: 0.34, weight: 0.44 },
  { lon: 127.8, lat: 42.4, rx: 2.8, ry: 3.6, rot: 0.45, weight: 0.48 },
  { lon: 116.5, lat: 26.2, rx: 5.4, ry: 3.4, rot: 0.42, weight: 0.42 },
  { lon: 121.0, lat: 23.7, rx: 1.1, ry: 2.4, rot: 0.24, weight: 0.66 },
  // Japan Alps
  { lon: 138.2, lat: 36.4, rx: 2.4, ry: 4.8, rot: 0.4, weight: 0.58 },
  // Alps / Pyrenees / Carpathians / Caucasus / Zagros / Urals / Scandinavia
  { lon: 10.2, lat: 46.5, rx: 6.8, ry: 2.4, rot: 0.16, weight: 0.78 },
  { lon: 43.8, lat: 42.4, rx: 5.2, ry: 2.2, rot: -0.32, weight: 0.74 },
  { lon: 51.0, lat: 32.5, rx: 7.5, ry: 4.4, rot: -0.52, weight: 0.62 },
  { lon: 59.5, lat: 59.0, rx: 2.6, ry: 11.5, rot: 0.08, weight: 0.42 },
  { lon: 12.5, lat: 63.5, rx: 3.8, ry: 8.5, rot: 0.44, weight: 0.55 },
  { lon: -4.5, lat: 32.2, rx: 6.5, ry: 2.5, rot: 0.28, weight: 0.52 },
  // Rockies & Sierra Madre
  { lon: -114.5, lat: 48.0, rx: 5.5, ry: 14.5, rot: -0.35, weight: 0.82 },
  { lon: -107.0, lat: 38.0, rx: 6.0, ry: 9.0, rot: -0.18, weight: 0.74 },
  { lon: -101.5, lat: 21.5, rx: 4.2, ry: 7.5, rot: -0.42, weight: 0.62 },
  { lon: -79.5, lat: 37.5, rx: 3.2, ry: 7.5, rot: 0.46, weight: 0.4 },
  // Andes
  { lon: -74.5, lat: -8.0, rx: 3.2, ry: 12.5, rot: -0.22, weight: 0.9 },
  { lon: -68.5, lat: -24.0, rx: 3.6, ry: 12.0, rot: 0.08, weight: 0.92 },
  { lon: -71.5, lat: -42.0, rx: 2.6, ry: 11.5, rot: 0.12, weight: 0.82 },
  // East African Highlands & Drakensberg
  { lon: 38.5, lat: 8.5, rx: 4.6, ry: 5.2, rot: 0.15, weight: 0.68 },
  { lon: 35.0, lat: -4.5, rx: 4.2, ry: 7.5, rot: 0.05, weight: 0.54 },
  { lon: 28.0, lat: -29.0, rx: 4.5, ry: 3.6, rot: 0.35, weight: 0.48 },
  // New Zealand Southern Alps & New Guinea
  { lon: 170.5, lat: -43.5, rx: 2.2, ry: 4.2, rot: 0.52, weight: 0.68 },
  { lon: 141.0, lat: -5.2, rx: 7.2, ry: 2.2, rot: -0.22, weight: 0.64 },
];

function mountainWeightAt(lon: number, lat: number, belts: MountainBelt[]): number {
  let maxW = 0;
  for (let i = 0; i < belts.length; i++) {
    const b = belts[i];
    const dLon = lon - b.lon;
    const dLat = lat - b.lat;
    // Quick reject before trig
    const maxR = b.rx > b.ry ? b.rx : b.ry;
    if (Math.abs(dLon) > maxR * 2.4 || Math.abs(dLat) > maxR * 2.4) continue;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const rx = (dLon * c + dLat * s) / b.rx;
    const ry = (-dLon * s + dLat * c) / b.ry;
    const d2 = rx * rx + ry * ry;
    if (d2 > 5.5) continue;
    const w = b.weight * Math.exp(-d2 * 0.85);
    if (w > maxW) maxW = w;
  }
  return maxW;
}

export interface WorldReliefMaps {
  bumpCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  hillshadeCanvas: HTMLCanvasElement;
  oceanBaseCanvas: HTMLCanvasElement;
}

/**
 * Generates offline physical material maps for the 3D cotton-paper globe:
 * - oceanBaseCanvas: warm ivory ocean with multi-pass engraved coastal shelf bathymetry & graticules
 * - hillshadeCanvas: warm NW directional Swiss-style shaded relief clipped to continents
 * - bumpCanvas: embossed coastlines + real mountain-chain relief + tactile cotton paper grain
 * - roughnessCanvas: smooth hand-varnished satin ocean (~0.56) vs matte embossed cotton-paper land (~0.88)
 */
export function buildWorldReliefMaps(worldFeatures: RegionFeature[]): WorldReliefMaps {
  const rw = 1024;
  const rh = 512;

  // 1. Rasterize land mask at relief resolution
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = rw;
  maskCanvas.height = rh;
  const maskCtx = maskCanvas.getContext('2d')!;
  const maskProj = d3Geo.geoEquirectangular().fitExtent(
    [
      [0, 0],
      [rw, rh],
    ],
    { type: 'Sphere' }
  );
  const maskPath = d3Geo.geoPath(maskProj, maskCtx);
  maskCtx.fillStyle = '#000';
  maskCtx.fillRect(0, 0, rw, rh);
  maskCtx.fillStyle = '#fff';
  for (const f of worldFeatures) {
    maskCtx.beginPath();
    maskPath(f);
    maskCtx.fill();
  }
  const maskData = maskCtx.getImageData(0, 0, rw, rh).data;

  // Softened land mask for smooth embossed coastal bevels
  const blurMaskCanvas = document.createElement('canvas');
  blurMaskCanvas.width = rw;
  blurMaskCanvas.height = rh;
  const blurMaskCtx = blurMaskCanvas.getContext('2d')!;
  blurMaskCtx.filter = 'blur(2.2px)';
  blurMaskCtx.drawImage(maskCanvas, 0, 0);
  blurMaskCtx.filter = 'none';
  const blurData = blurMaskCtx.getImageData(0, 0, rw, rh).data;

  // 2. Compute isotropic 3D spherical elevation field for landmasses (zero polar shearing or antimeridian seam!)
  const elev = new Float32Array(rw * rh);
  for (let y = 0; y < rh; y++) {
    const lat = 90 - ((y + 0.5) / rh) * 180;
    const latRad = (lat * Math.PI) / 180;
    const cosLat = Math.cos(latRad);
    const sinLat = Math.sin(latRad);
    for (let x = 0; x < rw; x++) {
      const idx = y * rw + x;
      const land = maskData[idx * 4] / 255;
      const bevel = blurData[idx * 4] / 255;
      if (land < 0.04 && bevel < 0.04) {
        elev[idx] = 0;
        continue;
      }
      const lon = ((x + 0.5) / rw) * 360 - 180;
      const lonRad = (lon * Math.PI) / 180;
      // Unit sphere coordinates -> 100% isotropic everywhere on the globe
      const sx = cosLat * Math.cos(lonRad);
      const sy = sinLat;
      const sz = cosLat * Math.sin(lonRad);

      const mWeight = mountainWeightAt(lon, lat, GLOBAL_MOUNTAIN_BELTS);
      const ridge = ridgedFbm3D(sx * 9.5 + 3.1, sy * 9.5 + 7.4, sz * 9.5 + 1.8, 4);
      const rolling = fbm3D(sx * 5.2 + 11.7, sy * 5.2 + 2.9, sz * 5.2 + 8.3, 3);
      const fine = valueNoise3D(sx * 24.0, sy * 24.0, sz * 24.0) * 0.055;
      // Raised embossed land plateau + subtle undulating plains + crisp sculpted mountain chains
      const h =
        bevel * 0.28 +
        land * (0.14 + rolling * 0.14 + mWeight * (0.28 + ridge * 0.56) + fine);
      elev[idx] = Math.min(1, h);
    }
  }

  // 3. Build bumpCanvas, roughnessCanvas, and hillshadeCanvas in one tight pixel pass
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = rw;
  bumpCanvas.height = rh;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(rw, rh);
  const bPix = bumpImg.data;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = rw;
  roughCanvas.height = rh;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(rw, rh);
  const rPix = roughImg.data;

  const hillCanvas = document.createElement('canvas');
  hillCanvas.width = rw;
  hillCanvas.height = rh;
  const hillCtx = hillCanvas.getContext('2d')!;
  const hillImg = hillCtx.createImageData(rw, rh);
  const hPix = hillImg.data;

  // NW directional sun vector (matches top-left warm studio lighting)
  const lx = -0.62;
  const ly = -0.56;
  const lz = 0.55;

  for (let y = 0; y < rh; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < rh - 1 ? y + 1 : rh - 1;
    for (let x = 0; x < rw; x++) {
      const xm = (x - 1 + rw) % rw;
      const xp = (x + 1) % rw;
      const idx = y * rw + x;
      const p4 = idx * 4;

      const land = maskData[p4] / 255;
      const hC = elev[idx];
      const paperMicro = (hash2(x, y) - 0.5) * 14;

      // Bump map: ocean smooth low plane (52), land raised plateau + mountains (96..250)
      const bumpVal = Math.max(
        0,
        Math.min(255, Math.round((land > 0.1 ? 58 + hC * 190 : 48 + hC * 90) + paperMicro))
      );
      bPix[p4] = bumpVal;
      bPix[p4 + 1] = bumpVal;
      bPix[p4 + 2] = bumpVal;
      bPix[p4 + 3] = 255;

      // Roughness map: ocean slightly satin-varnished (~144/255 = 0.56), land velvety matte cotton paper (~224/255 = 0.88)
      const roughVal = Math.max(
        0,
        Math.min(255, Math.round((144 + land * 80 + (hash2(x + 71, y + 31) - 0.5) * 10)))
      );
      rPix[p4] = roughVal;
      rPix[p4 + 1] = roughVal;
      rPix[p4 + 2] = roughVal;
      rPix[p4 + 3] = 255;

      // Directional shaded relief strictly on landmasses (warm sepia shadows + warm ivory sunlit ridges)
      if (land > 0.08) {
        const dx = (elev[y * rw + xp] - elev[y * rw + xm]) * 6.8;
        const dy = (elev[yp * rw + x] - elev[ym * rw + x]) * 6.8;
        const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        const nx = -dx * invLen;
        const ny = -dy * invLen;
        const nz = invLen;
        const dot = nx * lx + ny * ly + nz * lz;
        const delta = dot - 0.55; // centered near neutral flat slope

        if (delta < 0) {
          // Warm umber-sepia leeward mountain shadow
          const a = Math.min(0.42, -delta * 0.72) * land;
          hPix[p4] = 98;
          hPix[p4 + 1] = 78;
          hPix[p4 + 2] = 54;
          hPix[p4 + 3] = Math.round(a * 255);
        } else {
          // Soft sunlit warm-ivory windward ridge highlight
          const a = Math.min(0.34, delta * 0.62) * land;
          hPix[p4] = 255;
          hPix[p4 + 1] = 250;
          hPix[p4 + 2] = 238;
          hPix[p4 + 3] = Math.round(a * 255);
        }
      } else {
        hPix[p4 + 3] = 0;
      }
    }
  }

  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  hillCtx.putImageData(hillImg, 0, 0);

  // 4. Build cached 2048x1024 ocean bathymetry & engraved coastal water-lining base
  const ow = 2048;
  const oh = 1024;
  const oceanCanvas = document.createElement('canvas');
  oceanCanvas.width = ow;
  oceanCanvas.height = oh;
  const octx = oceanCanvas.getContext('2d')!;
  const oceanProj = d3Geo.geoEquirectangular().fitExtent(
    [
      [0, 0],
      [ow, oh],
    ],
    { type: 'Sphere' }
  );
  const oceanPath = d3Geo.geoPath(oceanProj, octx);

  // Warm cream cotton-paper ocean base (exact original palette!)
  octx.fillStyle = '#F6F1E6';
  octx.fillRect(0, 0, ow, oh);

  // Subtle latitude warmth wash (slightly deeper warm parchment near polar oceans)
  const latGrad = octx.createLinearGradient(0, 0, 0, oh);
  latGrad.addColorStop(0, 'rgba(222, 211, 192, 0.42)');
  latGrad.addColorStop(0.22, 'rgba(238, 229, 213, 0.14)');
  latGrad.addColorStop(0.5, 'rgba(255, 251, 243, 0.10)');
  latGrad.addColorStop(0.78, 'rgba(238, 229, 213, 0.14)');
  latGrad.addColorStop(1, 'rgba(222, 211, 192, 0.42)');
  octx.fillStyle = latGrad;
  octx.fillRect(0, 0, ow, oh);

  // Multi-pass coastal shelf bathymetry & antique engraved coastal water-lining
  const shelfPasses: Array<{ width: number; color: string }> = [
    { width: 22, color: 'rgba(182, 162, 132, 0.065)' },
    { width: 13, color: 'rgba(176, 155, 124, 0.085)' },
    { width: 6.5, color: 'rgba(158, 136, 106, 0.12)' },
    { width: 2.5, color: 'rgba(128, 106, 78, 0.16)' },
  ];
  octx.lineJoin = 'round';
  octx.lineCap = 'round';
  for (const pass of shelfPasses) {
    octx.beginPath();
    for (const f of worldFeatures) oceanPath(f);
    octx.strokeStyle = pass.color;
    octx.lineWidth = pass.width;
    octx.stroke();
  }

  // Engraved crisp water-lining contour ring (~5px offshore)
  octx.save();
  octx.beginPath();
  for (const f of worldFeatures) oceanPath(f);
  octx.strokeStyle = 'rgba(148, 128, 100, 0.15)';
  octx.lineWidth = 0.85;
  octx.stroke();
  octx.restore();

  // Whisper-thin sepia graticule lines (15° grid + delicate Tropics & Equator)
  octx.save();
  octx.beginPath();
  oceanPath(d3Geo.geoGraticule().step([15, 15])());
  octx.strokeStyle = 'rgba(155, 136, 110, 0.20)';
  octx.lineWidth = 0.75;
  octx.stroke();

  // Equator subtle double-weight engraved line
  octx.beginPath();
  oceanPath({
    type: 'LineString',
    coordinates: [
      [-180, 0],
      [0, 0],
      [180, 0],
    ],
  });
  octx.strokeStyle = 'rgba(140, 118, 88, 0.30)';
  octx.lineWidth = 1.05;
  octx.stroke();

  // Tropics of Cancer & Capricorn dashed engraved hairlines
  octx.setLineDash([5, 5]);
  octx.strokeStyle = 'rgba(145, 124, 95, 0.24)';
  octx.lineWidth = 0.75;
  for (const lat of [23.44, -23.44]) {
    octx.beginPath();
    oceanPath({
      type: 'LineString',
      coordinates: [
        [-180, lat],
        [0, lat],
        [180, lat],
      ],
    });
    octx.stroke();
  }
  octx.restore();

  return {
    bumpCanvas,
    roughnessCanvas: roughCanvas,
    hillshadeCanvas: hillCanvas,
    oceanBaseCanvas: oceanCanvas,
  };
}

/**
 * Generates an offscreen topographic shaded-relief canvas for the 2D China detail map,
 * clipped cleanly to China's landmass and aligned to the active Albers projection.
 */
export function buildChinaReliefCanvas(
  width: number,
  height: number,
  proj: d3Geo.GeoProjection,
  provinceFeatures: Feature<Geometry, { adcode: string; name: string; shortName: string }>[]
): HTMLCanvasElement {
  // Compute at 0.5x internal resolution for ultra-fast resize (~8ms) and silky smooth shading
  const scale = 0.5;
  const rw = Math.max(240, Math.round(width * scale));
  const rh = Math.max(180, Math.round(height * scale));

  const out = document.createElement('canvas');
  out.width = rw;
  out.height = rh;
  const ctx = out.getContext('2d')!;

  // Rasterize landmass mask in projected coordinates
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = rw;
  maskCanvas.height = rh;
  const mctx = maskCanvas.getContext('2d')!;
  mctx.save();
  mctx.scale(scale, scale);
  const pathGen = d3Geo.geoPath(proj, mctx);
  mctx.fillStyle = '#fff';
  for (const f of provinceFeatures) {
    if (f.properties.adcode === '100000_JD') continue;
    mctx.beginPath();
    pathGen(f);
    mctx.fill();
  }
  mctx.restore();

  const maskData = mctx.getImageData(0, 0, rw, rh).data;
  const elev = new Float32Array(rw * rh);
  const chinaBelts = GLOBAL_MOUNTAIN_BELTS.slice(0, 14);
  const invert = proj.invert;

  if (invert) {
    for (let y = 0; y < rh; y++) {
      const py = (y + 0.5) / scale;
      for (let x = 0; x < rw; x++) {
        const idx = y * rw + x;
        if (maskData[idx * 4 + 3] < 20) continue;
        const ll = invert([(x + 0.5) / scale, py]);
        if (!ll) continue;
        const [lon, lat] = ll;
        const mW = mountainWeightAt(lon, lat, chinaBelts);
        const ridge = ridgedFbm2D(lon * 0.24 + 5.1, lat * 0.24 + 9.3, 4);
        const rolling = fbm2D(lon * 0.14 + 17.2, lat * 0.14 + 3.8, 3);
        elev[idx] = 0.12 + rolling * 0.16 + mW * (0.28 + ridge * 0.56);
      }
    }
  }

  const img = ctx.createImageData(rw, rh);
  const pix = img.data;
  const lx = -0.64;
  const ly = -0.56;
  const lz = 0.52;

  for (let y = 0; y < rh; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < rh - 1 ? y + 1 : rh - 1;
    for (let x = 0; x < rw; x++) {
      const idx = y * rw + x;
      const p4 = idx * 4;
      const alphaMask = maskData[p4 + 3] / 255;
      if (alphaMask < 0.08) continue;

      const xm = x > 0 ? x - 1 : 0;
      const xp = x < rw - 1 ? x + 1 : rw - 1;
      const dx = (elev[y * rw + xp] - elev[y * rw + xm]) * 6.2;
      const dy = (elev[yp * rw + x] - elev[ym * rw + x]) * 6.2;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const dot = -dx * invLen * lx - dy * invLen * ly + invLen * lz;
      const delta = dot - 0.52;

      if (delta < 0) {
        const a = Math.min(0.34, -delta * 0.56) * alphaMask;
        pix[p4] = 104;
        pix[p4 + 1] = 82;
        pix[p4 + 2] = 56;
        pix[p4 + 3] = Math.round(a * 255);
      } else {
        const a = Math.min(0.28, delta * 0.48) * alphaMask;
        pix[p4] = 255;
        pix[p4 + 1] = 251;
        pix[p4 + 2] = 240;
        pix[p4 + 3] = Math.round(a * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}
