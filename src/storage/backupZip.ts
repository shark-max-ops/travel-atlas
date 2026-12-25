import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { AtlasSettings, MemoryPhoto, RegionRecord } from '../types/atlas';
import { dbGetAllBlobs, dbReplaceAllData, dbSaveSettings } from './db';

interface AtlasArchiveManifest {
  format: 'travel-atlas-archive-v1';
  exportedAt: string;
  regions: RegionRecord[];
  photos: MemoryPhoto[];
  settings?: AtlasSettings;
}

export async function exportAtlasZip(
  regions: Record<string, RegionRecord>,
  photos: Record<string, MemoryPhoto>,
  settings: AtlasSettings
): Promise<{ filename: string; photoCount: number }> {
  const blobs = await dbGetAllBlobs();
  const regionList = Object.values(regions);
  const photoList = Object.values(photos);

  const manifest: AtlasArchiveManifest = {
    format: 'travel-atlas-archive-v1',
    exportedAt: new Date().toISOString(),
    regions: regionList,
    photos: photoList,
    settings,
  };

  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
  };

  for (const b of blobs) {
    const ab = await b.blob.arrayBuffer();
    const ext = b.blob.type.includes('jpeg') ? 'jpg' : 'webp';
    files[`blobs/${b.key}.${ext}`] = new Uint8Array(ab);
  }

  const zipped = zipSync(files, { level: 0 }); // Images are already compressed WebP/JPEG
  const bytes = new Uint8Array(zipped.byteLength);
  bytes.set(zipped);
  const zipBlob = new Blob([bytes], { type: 'application/zip' });
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const filename = `旅迹-ATLAS-备份-${stamp}.atlas.zip`;

  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  return { filename, photoCount: photoList.length };
}

export async function importAtlasZip(file: File): Promise<{
  regions: Record<string, RegionRecord>;
  photos: Record<string, MemoryPhoto>;
  settings?: AtlasSettings;
}> {
  const ab = await file.arrayBuffer();
  const unzipped = unzipSync(new Uint8Array(ab));
  const manifestBytes = unzipped['manifest.json'];
  if (!manifestBytes) {
    throw new Error('备份包缺少 manifest.json，请确认是否为有效的 .atlas.zip 文件');
  }
  const manifest = JSON.parse(strFromU8(manifestBytes)) as AtlasArchiveManifest;
  if (manifest.format !== 'travel-atlas-archive-v1') {
    throw new Error('不支持的备份格式版本');
  }

  const blobs: Array<{ key: string; blob: Blob }> = [];
  for (const [entryPath, data] of Object.entries(unzipped)) {
    if (!entryPath.startsWith('blobs/')) continue;
    const base = entryPath.slice('blobs/'.length);
    const dotIdx = base.lastIndexOf('.');
    const key = dotIdx > 0 ? base.slice(0, dotIdx) : base;
    const ext = dotIdx > 0 ? base.slice(dotIdx + 1).toLowerCase() : 'webp';
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/webp';
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    blobs.push({ key, blob: new Blob([copy], { type: mime }) });
  }

  await dbReplaceAllData(manifest.regions || [], manifest.photos || [], blobs);
  if (manifest.settings) {
    await dbSaveSettings(manifest.settings);
  }

  const regions: Record<string, RegionRecord> = {};
  for (const r of manifest.regions || []) regions[r.regionId] = r;
  const photos: Record<string, MemoryPhoto> = {};
  for (const p of manifest.photos || []) photos[p.id] = p;

  return { regions, photos, settings: manifest.settings };
}
