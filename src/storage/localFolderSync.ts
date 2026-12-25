import type { AtlasSettings, MemoryPhoto, RegionRecord } from '../types/atlas';
import { dbGetAllBlobs, dbReplaceAllData } from './db';

interface DirectoryHandleLike {
  name: string;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandleLike>;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirectoryHandleLike>;
  entries(): AsyncIterable<[string, { kind: 'file' | 'directory' } & FileHandleLike]>;
}

interface FileHandleLike {
  getFile(): Promise<File>;
  createWritable(): Promise<{
    write(data: Blob | string): Promise<void>;
    close(): Promise<void>;
  }>;
}

let activeFolderHandle: DirectoryHandleLike | null = null;

export function isLocalFolderSyncSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export function getActiveFolderName(): string | null {
  return activeFolderHandle?.name || null;
}

export async function pickAndSyncLocalFolder(
  regions: Record<string, RegionRecord>,
  photos: Record<string, MemoryPhoto>,
  settings: AtlasSettings
): Promise<{ folderName: string; fileCount: number }> {
  if (!isLocalFolderSyncSupported()) {
    throw new Error('当前浏览器不支持本地文件夹直连，请使用 Chrome / Edge，或使用下方的 .atlas.zip 一键备份');
  }
  const picker = (window as unknown as {
    showDirectoryPicker: (opts?: { mode?: string }) => Promise<DirectoryHandleLike>;
  }).showDirectoryPicker;
  activeFolderHandle = await picker({ mode: 'readwrite' });
  const fileCount = await writeToActiveFolder(regions, photos, settings);
  return { folderName: activeFolderHandle.name, fileCount };
}

export async function writeToActiveFolder(
  regions: Record<string, RegionRecord>,
  photos: Record<string, MemoryPhoto>,
  settings: AtlasSettings
): Promise<number> {
  if (!activeFolderHandle) {
    throw new Error('尚未绑定本地目录');
  }
  const manifest = {
    format: 'travel-atlas-folder-v1',
    syncedAt: new Date().toISOString(),
    regions: Object.values(regions),
    photos: Object.values(photos),
    settings,
  };

  const manifestHandle = await activeFolderHandle.getFileHandle('atlas-manifest.json', { create: true });
  const mw = await manifestHandle.createWritable();
  await mw.write(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json;charset=utf-8' }));
  await mw.close();

  const blobsDir = await activeFolderHandle.getDirectoryHandle('blobs', { create: true });
  const blobs = await dbGetAllBlobs();
  let count = 1;
  for (const b of blobs) {
    const ext = b.blob.type.includes('jpeg') ? 'jpg' : 'webp';
    const fh = await blobsDir.getFileHandle(`${b.key}.${ext}`, { create: true });
    const fw = await fh.createWritable();
    await fw.write(b.blob);
    await fw.close();
    count++;
  }
  return count;
}

export async function loadFromLocalFolder(): Promise<{
  folderName: string;
  regions: Record<string, RegionRecord>;
  photos: Record<string, MemoryPhoto>;
}> {
  if (!isLocalFolderSyncSupported()) {
    throw new Error('当前浏览器不支持读取本地文件夹');
  }
  const picker = (window as unknown as {
    showDirectoryPicker: (opts?: { mode?: string }) => Promise<DirectoryHandleLike>;
  }).showDirectoryPicker;
  const handle = await picker({ mode: 'readwrite' });
  activeFolderHandle = handle;

  const manifestHandle = await handle.getFileHandle('atlas-manifest.json');
  const manifestFile = await manifestHandle.getFile();
  const manifest = JSON.parse(await manifestFile.text()) as {
    regions: RegionRecord[];
    photos: MemoryPhoto[];
  };

  const blobs: Array<{ key: string; blob: Blob }> = [];
  try {
    const blobsDir = await handle.getDirectoryHandle('blobs');
    for await (const [filename, entry] of blobsDir.entries()) {
      if (entry.kind !== 'file') continue;
      const dotIdx = filename.lastIndexOf('.');
      const key = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
      const file = await entry.getFile();
      blobs.push({ key, blob: file });
    }
  } catch {
    // No blobs dir yet
  }

  await dbReplaceAllData(manifest.regions || [], manifest.photos || [], blobs);
  const regions: Record<string, RegionRecord> = {};
  for (const r of manifest.regions || []) regions[r.regionId] = r;
  const photos: Record<string, MemoryPhoto> = {};
  for (const p of manifest.photos || []) photos[p.id] = p;
  return { folderName: handle.name, regions, photos };
}
