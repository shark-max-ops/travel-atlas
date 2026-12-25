import exifr from 'exifr';
import type { AtlasSettings, MemoryPhoto, PhotoExif, RegionRecord } from '../types/atlas';

const DB_NAME = 'travel-atlas-db-v1';
const DB_VERSION = 1;

interface BlobEntry {
  key: string;
  blob: Blob;
}

interface MetaEntry {
  key: string;
  value: unknown;
}

export const DEFAULT_SETTINGS: AtlasSettings = {
  soundEnabled: true,
  motionMode: 'cinematic',
  defaultFrameStyle: 'walnut',
  showFlightArcs: true,
  showLabelsOnMap: true,
};

let dbPromise: Promise<IDBDatabase> | null = null;
const urlCache = new Map<string, string>();

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('regions')) {
        db.createObjectStore('regions', { keyPath: 'regionId' });
      }
      if (!db.objectStoreNames.contains('photos')) {
        const store = db.createObjectStore('photos', { keyPath: 'id' });
        store.createIndex('regionId', 'regionId', { unique: false });
      }
      if (!db.objectStoreNames.contains('blobs')) {
        db.createObjectStore('blobs', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function dbLoadAll(): Promise<{
  regions: Record<string, RegionRecord>;
  photos: Record<string, MemoryPhoto>;
  settings: AtlasSettings;
  hasInitialized: boolean;
  presetVersion: string | null;
}> {
  const db = await openDb();
  const tx = db.transaction(['regions', 'photos', 'meta'], 'readonly');
  const [regionList, photoList, settingsMeta, initMeta, presetVerMeta] = await Promise.all([
    reqPromise(tx.objectStore('regions').getAll()) as Promise<RegionRecord[]>,
    reqPromise(tx.objectStore('photos').getAll()) as Promise<MemoryPhoto[]>,
    reqPromise(tx.objectStore('meta').get('settings')) as Promise<MetaEntry | undefined>,
    reqPromise(tx.objectStore('meta').get('hasInitialized')) as Promise<MetaEntry | undefined>,
    reqPromise(tx.objectStore('meta').get('presetVersion')) as Promise<MetaEntry | undefined>,
  ]);

  const regions: Record<string, RegionRecord> = {};
  for (const r of regionList) regions[r.regionId] = r;

  const photos: Record<string, MemoryPhoto> = {};
  for (const p of photoList) photos[p.id] = p;

  const settings: AtlasSettings = {
    ...DEFAULT_SETTINGS,
    ...((settingsMeta?.value as Partial<AtlasSettings>) || {}),
  };

  return {
    regions,
    photos,
    settings,
    hasInitialized: Boolean(initMeta?.value),
    presetVersion: typeof presetVerMeta?.value === 'string' ? presetVerMeta.value : null,
  };
}

export async function dbSaveRegion(record: RegionRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('regions', 'readwrite');
  tx.objectStore('regions').put(record);
  await txDone(tx);
}

export async function dbDeleteRegion(regionId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('regions', 'readwrite');
  tx.objectStore('regions').delete(regionId);
  await txDone(tx);
}

export async function dbSavePhoto(photo: MemoryPhoto): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('photos', 'readwrite');
  tx.objectStore('photos').put(photo);
  await txDone(tx);
}

export async function dbSavePhotoWithBlobs(
  photo: MemoryPhoto,
  thumbBlob: Blob,
  fullBlob: Blob
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['photos', 'blobs'], 'readwrite');
  tx.objectStore('photos').put(photo);
  tx.objectStore('blobs').put({ key: photo.thumbKey, blob: thumbBlob } satisfies BlobEntry);
  tx.objectStore('blobs').put({ key: photo.fullKey, blob: fullBlob } satisfies BlobEntry);
  await txDone(tx);
}

export async function dbDeletePhoto(photo: MemoryPhoto): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['photos', 'blobs'], 'readwrite');
  tx.objectStore('photos').delete(photo.id);
  tx.objectStore('blobs').delete(photo.thumbKey);
  tx.objectStore('blobs').delete(photo.fullKey);
  await txDone(tx);
  revokeBlobUrl(photo.thumbKey);
  revokeBlobUrl(photo.fullKey);
}

function isStaticAssetKey(key: string | undefined | null): key is string {
  return Boolean(key && (key.startsWith('/') || key.startsWith('http://') || key.startsWith('https://')));
}

export async function dbGetBlob(key: string): Promise<Blob | null> {
  if (isStaticAssetKey(key)) {
    try {
      const res = await fetch(key);
      return res.ok ? await res.blob() : null;
    } catch {
      return null;
    }
  }
  const db = await openDb();
  const tx = db.transaction('blobs', 'readonly');
  const entry = (await reqPromise(tx.objectStore('blobs').get(key))) as BlobEntry | undefined;
  return entry?.blob || null;
}

export async function dbGetAllBlobs(): Promise<BlobEntry[]> {
  const db = await openDb();
  const tx = db.transaction('blobs', 'readonly');
  return (await reqPromise(tx.objectStore('blobs').getAll())) as BlobEntry[];
}

export async function dbSaveSettings(settings: AtlasSettings): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key: 'settings', value: settings });
  await txDone(tx);
}

export async function dbSetInitialized(val: boolean): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key: 'hasInitialized', value: val });
  await txDone(tx);
}

export async function dbSetPresetVersion(version: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key: 'presetVersion', value: version });
  await txDone(tx);
}

export async function dbClearAllData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['regions', 'photos', 'blobs'], 'readwrite');
  tx.objectStore('regions').clear();
  tx.objectStore('photos').clear();
  tx.objectStore('blobs').clear();
  await txDone(tx);
  revokeAllBlobUrls();
}

export async function dbReplaceAllData(
  regions: RegionRecord[],
  photos: MemoryPhoto[],
  blobs: BlobEntry[]
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['regions', 'photos', 'blobs'], 'readwrite');
  const rStore = tx.objectStore('regions');
  const pStore = tx.objectStore('photos');
  const bStore = tx.objectStore('blobs');
  rStore.clear();
  pStore.clear();
  bStore.clear();
  for (const r of regions) rStore.put(r);
  for (const p of photos) pStore.put(p);
  for (const b of blobs) bStore.put(b);
  await txDone(tx);
  revokeAllBlobUrls();
}

export function getCachedBlobUrl(key: string | undefined | null): string | null {
  if (!key) return null;
  if (isStaticAssetKey(key)) return key;
  return urlCache.get(key) || null;
}

export async function getBlobObjectUrl(key: string): Promise<string | null> {
  if (isStaticAssetKey(key)) return key;
  const cached = urlCache.get(key);
  if (cached) return cached;
  const blob = await dbGetBlob(key);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(key, url);
  return url;
}

export function revokeBlobUrl(key: string): void {
  if (isStaticAssetKey(key)) return;
  const url = urlCache.get(key);
  if (url) {
    URL.revokeObjectURL(url);
    urlCache.delete(key);
  }
}

export function revokeAllBlobUrls(): void {
  for (const url of urlCache.values()) {
    URL.revokeObjectURL(url);
  }
  urlCache.clear();
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) {
          resolve(b);
        } else {
          canvas.toBlob(
            (fb) => (fb ? resolve(fb) : reject(new Error('图片编码失败'))),
            'image/jpeg',
            quality
          );
        }
      },
      'image/webp',
      quality
    );
  });
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/** Extract two soft muted ambient tones from an image canvas to harmonize with wood & cotton paper */
function extractWarmPalette(canvas: HTMLCanvasElement): [string, string] {
  const sample = document.createElement('canvas');
  sample.width = 24;
  sample.height = 24;
  const sctx = sample.getContext('2d');
  if (!sctx) return ['#C97B5D', '#EDE6DC'];
  sctx.drawImage(canvas, 0, 0, 24, 24);
  const data = sctx.getImageData(0, 0, 24, 24).data;

  let rSum = 0, gSum = 0, bSum = 0, count = 0;
  let accentR = 190, accentG = 145, accentB = 110, bestScore = -1;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
    if (lum > 0.12 && lum < 0.92) {
      rSum += r; gSum += g; bSum += b; count++;
      const sat = max === 0 ? 0 : (max - min) / max;
      const score = sat * (1 - Math.abs(lum - 0.55));
      if (score > bestScore) {
        bestScore = score;
        accentR = r; accentG = g; accentB = b;
      }
    }
  }
  const avgR = count ? rSum / count : 186;
  const avgG = count ? gSum / count : 158;
  const avgB = count ? bSum / count : 132;
  // Blend 28% toward warm paper so accents never clash violently
  const blend = (c: number, target: number, t: number) => c * (1 - t) + target * t;
  const primary = rgbToHex(blend(accentR, 214, 0.22), blend(accentG, 194, 0.22), blend(accentB, 170, 0.22));
  const soft = rgbToHex(blend(avgR, 237, 0.45), blend(avgG, 230, 0.45), blend(avgB, 220, 0.45));
  return [primary, soft];
}

export async function readPhotoExif(file: File): Promise<{
  takenAt?: string;
  gps?: { lat: number; lng: number };
  exif?: PhotoExif;
}> {
  try {
    const parsed = await exifr.parse(file, {
      gps: true,
      tiff: true,
      exif: true,
    });
    if (!parsed) return {};
    let takenAt: string | undefined;
    const rawDate = parsed.DateTimeOriginal || parsed.CreateDate || parsed.ModifyDate;
    if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
      const y = rawDate.getFullYear();
      const m = String(rawDate.getMonth() + 1).padStart(2, '0');
      const d = String(rawDate.getDate()).padStart(2, '0');
      takenAt = `${y}-${m}-${d}`;
    }
    const gps =
      typeof parsed.latitude === 'number' &&
      typeof parsed.longitude === 'number' &&
      !Number.isNaN(parsed.latitude) &&
      !Number.isNaN(parsed.longitude)
        ? { lat: parsed.latitude, lng: parsed.longitude }
        : undefined;

    const camera = [parsed.Make, parsed.Model].filter(Boolean).join(' ').trim() || undefined;
    const lens = parsed.LensModel ? String(parsed.LensModel).trim() : undefined;
    const focal = parsed.FocalLength ? `${Math.round(Number(parsed.FocalLength))}mm` : undefined;
    const exif = camera || lens || focal ? { camera, lens, focal } : undefined;
    return { takenAt, gps, exif };
  } catch {
    return {};
  }
}

export async function processImageFile(file: File | Blob): Promise<{
  thumbBlob: Blob;
  fullBlob: Blob;
  width: number;
  height: number;
  palette: [string, string];
  takenAt?: string;
  gps?: { lat: number; lng: number };
  exif?: PhotoExif;
}> {
  const exifData = file instanceof File ? await readPhotoExif(file) : {};

  // Use createImageBitmap with EXIF orientation auto-fix
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await createImageBitmap(file);
  }

  const origW = bitmap.width;
  const origH = bitmap.height;

  const drawResized = (maxSide: number): HTMLCanvasElement => {
    const scale = Math.min(1, maxSide / Math.max(origW, origH));
    const w = Math.max(1, Math.round(origW * scale));
    const h = Math.max(1, Math.round(origH * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
    return c;
  };

  const fullCanvas = drawResized(2048);
  const thumbCanvas = drawResized(520);
  bitmap.close();

  const palette = extractWarmPalette(thumbCanvas);
  const [fullBlob, thumbBlob] = await Promise.all([
    canvasToBlob(fullCanvas, 0.88),
    canvasToBlob(thumbCanvas, 0.82),
  ]);

  return {
    thumbBlob,
    fullBlob,
    width: fullCanvas.width,
    height: fullCanvas.height,
    palette,
    ...exifData,
  };
}
