import type { MemoryPhoto, RegionRecord } from '../types/atlas';
import {
  dbClearAllData,
  dbSavePhoto,
  dbSaveRegion,
  dbSetInitialized,
  dbSetPresetVersion,
} from './db';

export interface AtlasPresetPayload {
  version: string;
  generatedAt: string;
  regions: Record<string, RegionRecord>;
  photos: Record<string, MemoryPhoto>;
}

export async function fetchBuiltinPreset(): Promise<AtlasPresetPayload | null> {
  try {
    const res = await fetch('/memories/preset.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    return (await res.json()) as AtlasPresetPayload;
  } catch {
    return null;
  }
}

export async function installBuiltinPresetToDb(): Promise<{
  version: string;
  regions: Record<string, RegionRecord>;
  photos: Record<string, MemoryPhoto>;
} | null> {
  const preset = await fetchBuiltinPreset();
  if (!preset) return null;

  await dbClearAllData();
  for (const r of Object.values(preset.regions)) {
    await dbSaveRegion(r);
  }
  for (const p of Object.values(preset.photos)) {
    await dbSavePhoto(p);
  }
  await dbSetInitialized(true);
  await dbSetPresetVersion(preset.version);
  return {
    version: preset.version,
    regions: preset.regions,
    photos: preset.photos,
  };
}

/**
 * Seamlessly merge newly added built-in preset regions/photos when preset.json advances,
 * while strictly preserving any existing user edits or locally imported memories.
 */
export async function mergeBuiltinPresetIntoDb(
  preset: AtlasPresetPayload,
  currentRegions: Record<string, RegionRecord>,
  currentPhotos: Record<string, MemoryPhoto>
): Promise<{
  regions: Record<string, RegionRecord>;
  photos: Record<string, MemoryPhoto>;
  addedRegionCount: number;
  addedPhotoCount: number;
}> {
  const nextRegions: Record<string, RegionRecord> = { ...currentRegions };
  const nextPhotos: Record<string, MemoryPhoto> = { ...currentPhotos };
  let addedRegionCount = 0;
  let addedPhotoCount = 0;

  for (const [rid, pRegion] of Object.entries(preset.regions)) {
    const existing = nextRegions[rid];
    if (!existing) {
      nextRegions[rid] = pRegion;
      await dbSaveRegion(pRegion);
      addedRegionCount++;
    } else {
      // Merge any newly added visit chapters for an existing preset region
      const existingVisitIds = new Set(existing.visits.map((v) => v.id));
      const newVisits = pRegion.visits.filter((v) => !existingVisitIds.has(v.id));
      if (newVisits.length > 0) {
        const mergedRegion: RegionRecord = {
          ...existing,
          visits: [...existing.visits, ...newVisits],
        };
        nextRegions[rid] = mergedRegion;
        await dbSaveRegion(mergedRegion);
      }
    }
  }

  for (const [pid, pPhoto] of Object.entries(preset.photos)) {
    if (!nextPhotos[pid]) {
      nextPhotos[pid] = pPhoto;
      await dbSavePhoto(pPhoto);
      addedPhotoCount++;
    }
  }

  await dbSetPresetVersion(preset.version);
  return {
    regions: nextRegions,
    photos: nextPhotos,
    addedRegionCount,
    addedPhotoCount,
  };
}
