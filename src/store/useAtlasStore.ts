import { create } from 'zustand';
import type {
  AtlasSettings,
  FrameStyle,
  GalleryViewMode,
  MapScope,
  MemoryPhoto,
  RegionProperties,
  RegionRecord,
  RegionStatus,
  TripVisit,
} from '../types/atlas';
import { pickRegionWatercolor, pickWashiStyle } from '../types/atlas';
import {
  DEFAULT_SETTINGS,
  dbClearAllData,
  dbDeletePhoto,
  dbDeleteRegion,
  dbLoadAll,
  dbSavePhoto,
  dbSavePhotoWithBlobs,
  dbSaveRegion,
  dbSaveSettings,
  dbSetInitialized,
  getBlobObjectUrl,
  getCachedBlobUrl,
  processImageFile,
} from '../storage/db';
import { loadGeoData, type LoadedGeoData } from '../engine/geoLoader';
import {
  fetchBuiltinPreset,
  installBuiltinPresetToDb,
  mergeBuiltinPresetIntoDb,
} from '../storage/presetLoader';
import { foley } from '../audio/foleySynth';

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PortalState {
  phase: 'idle' | 'curtain' | 'entering' | 'inside' | 'exiting';
  regionId: string | null;
  sourceRect?: ScreenRect;
  exitFromRect?: ScreenRect;
  coverUrl?: string | null;
  nonce: number;
}

export interface TerritoryBanner {
  id: number;
  regionName: string;
  enName: string;
  coords: string;
  badgeNumber: number;
}

export interface ToastNotice {
  id: number;
  text: string;
  tone?: 'warm' | 'success' | 'warn';
}

interface AtlasStoreState {
  ready: boolean;
  loadError: string | null;
  geo: LoadedGeoData | null;

  scope: MapScope;
  regions: Record<string, RegionRecord>;
  photos: Record<string, MemoryPhoto>;
  settings: AtlasSettings;

  // Interactive map UI states
  hoveredRegionId: string | null;
  selectedRegionId: string | null;
  selectedAnchorPos: { x: number; y: number } | null;
  bulkPaintMode: boolean;
  bulkPaintStatus: RegionStatus;
  focusRequest: { regionId: string; nonce: number } | null;

  // Portal & Gallery states
  portal: PortalState;
  galleryView: GalleryViewMode;
  activePhotoId: string | null;
  activeVisitId: string | 'all';

  // Timeline replay states
  replayActive: boolean;
  replayYearLimit: number | null; // null = show all
  replayStepRegionId: string | null;

  // Overlays / Drawers
  settingsOpen: boolean;
  passportOpen: boolean;
  searchOpen: boolean;
  importModalOpen: boolean;
  pendingImportFiles: File[];

  // Ceremonial feedback
  territoryBanner: TerritoryBanner | null;
  toast: ToastNotice | null;

  // Actions
  bootstrap: () => Promise<void>;
  setScope: (scope: MapScope, focusRegionId?: string) => void;
  setHoveredRegion: (id: string | null) => void;
  selectRegion: (id: string | null, screenPos?: { x: number; y: number } | null) => void;
  requestFocusRegion: (regionId: string) => void;
  setBulkPaintMode: (enabled: boolean) => void;
  setBulkPaintStatus: (status: RegionStatus) => void;

  setRegionStatus: (
    regionId: string,
    status: RegionStatus,
    opts?: { silent?: boolean; date?: string }
  ) => Promise<void>;
  updateRegionMeta: (
    regionId: string,
    patch: Partial<Pick<RegionRecord, 'signatureNote' | 'diaryNote' | 'firstVisitedAt' | 'tintColor' | 'coverPhotoId'>>
  ) => Promise<void>;
  addVisitChapter: (regionId: string, visit: Omit<TripVisit, 'id'>) => Promise<TripVisit>;

  enterMemoryRoom: (
    regionId: string,
    opts?: {
      sourceRect?: ScreenRect;
      origin?: { x: number; y: number };
      coverUrl?: string | null;
    }
  ) => void;
  finishPortalCurtain: () => void;
  finishPortalEnter: () => void;
  exitMemoryRoom: (exitFromRect?: ScreenRect, coverUrl?: string | null) => void;
  finishPortalExit: () => void;
  setGalleryView: (mode: GalleryViewMode) => void;
  setActivePhotoId: (id: string | null) => void;
  setActiveVisitId: (id: string | 'all') => void;

  addPhotoToRegion: (
    regionId: string,
    file: File,
    opts?: { visitId?: string; caption?: string; storyBack?: string; frameStyle?: FrameStyle }
  ) => Promise<MemoryPhoto>;
  updatePhoto: (photoId: string, patch: Partial<MemoryPhoto>) => Promise<void>;
  deletePhoto: (photoId: string) => Promise<void>;
  applyFrameStyleToRegion: (regionId: string, style: FrameStyle) => Promise<void>;

  updateSettings: (patch: Partial<AtlasSettings>) => Promise<void>;
  setSettingsOpen: (open: boolean) => void;
  setPassportOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  openImportModal: (files?: File[]) => void;
  closeImportModal: () => void;

  setReplayState: (patch: Partial<{ replayActive: boolean; replayYearLimit: number | null; replayStepRegionId: string | null }>) => void;

  loadDemoData: () => Promise<void>;
  clearAllMemories: () => Promise<void>;
  replaceFromBackup: (regions: Record<string, RegionRecord>, photos: Record<string, MemoryPhoto>, settings?: AtlasSettings) => void;
  showToast: (text: string, tone?: 'warm' | 'success' | 'warn') => void;
  dismissBanner: () => void;
}

let bannerTimer: number | null = null;
let toastTimer: number | null = null;

export const useAtlasStore = create<AtlasStoreState>((set, get) => ({
  ready: false,
  loadError: null,
  geo: null,

  scope: 'world',
  regions: {},
  photos: {},
  settings: DEFAULT_SETTINGS,

  hoveredRegionId: null,
  selectedRegionId: null,
  selectedAnchorPos: null,
  bulkPaintMode: false,
  bulkPaintStatus: 'visited',
  focusRequest: null,

  portal: { phase: 'idle', regionId: null, nonce: 0 },
  galleryView: 'scrapbook',
  activePhotoId: null,
  activeVisitId: 'all',

  replayActive: false,
  replayYearLimit: null,
  replayStepRegionId: null,

  settingsOpen: false,
  passportOpen: false,
  searchOpen: false,
  importModalOpen: false,
  pendingImportFiles: [],

  territoryBanner: null,
  toast: null,

  bootstrap: async () => {
    try {
      const [geo, loaded, builtinPreset] = await Promise.all([
        loadGeoData(),
        dbLoadAll(),
        fetchBuiltinPreset(),
      ]);
      let { regions, photos } = loaded;
      const { settings, hasInitialized, presetVersion } = loaded;
      foley.setEnabled(settings.soundEnabled);

      // Load built-in personal archive on any new browser/computer,
      // cleanly upgrade away from older fake demo data (photo_demo_*),
      // OR seamlessly merge newly added preset journeys when preset.version advances.
      const existingPhotos = Object.values(photos);
      const isOldFakeDemo =
        existingPhotos.length > 0 &&
        existingPhotos.every((p) => p.id.startsWith('photo_demo_'));

      if (
        builtinPreset &&
        ((!hasInitialized && Object.keys(regions).length === 0) || isOldFakeDemo)
      ) {
        const installed = await installBuiltinPresetToDb();
        if (installed) {
          regions = installed.regions;
          photos = installed.photos;
        }
      } else if (builtinPreset && presetVersion !== builtinPreset.version) {
        const merged = await mergeBuiltinPresetIntoDb(builtinPreset, regions, photos);
        regions = merged.regions;
        photos = merged.photos;
      }

      set({
        ready: true,
        geo,
        regions,
        photos,
        settings,
      });
    } catch (err) {
      set({
        ready: true,
        loadError: err instanceof Error ? err.message : '初始化图鉴数据失败',
      });
    }
  },

  setScope: (scope, focusRegionId) => {
    const prev = get().scope;
    if (prev !== scope) foley.playBrassClick();
    set((s) => ({
      scope,
      selectedRegionId: null,
      selectedAnchorPos: null,
      hoveredRegionId: null,
      focusRequest: focusRegionId ? { regionId: focusRegionId, nonce: Date.now() } : s.focusRequest,
    }));
  },

  setHoveredRegion: (id) => {
    const prev = get().hoveredRegionId;
    if (id && id !== prev) {
      foley.playPaperTick();
    }
    set({ hoveredRegionId: id });
  },

  selectRegion: (id, screenPos = null) => {
    if (id) foley.playBrassClick();
    set({
      selectedRegionId: id,
      selectedAnchorPos: screenPos,
    });
  },

  requestFocusRegion: (regionId) => {
    const geo = get().geo;
    const meta = geo?.allById.get(regionId);
    if (!meta) return;
    set({
      scope: meta.scope,
      selectedRegionId: regionId,
      selectedAnchorPos: null,
      focusRequest: { regionId, nonce: Date.now() },
    });
  },

  setBulkPaintMode: (enabled) => {
    foley.playBrassClick();
    set({
      bulkPaintMode: enabled,
      selectedRegionId: enabled ? null : get().selectedRegionId,
      selectedAnchorPos: null,
    });
  },

  setBulkPaintStatus: (status) => {
    foley.playBrassClick();
    set({ bulkPaintStatus: status });
  },

  setRegionStatus: async (regionId, status, opts) => {
    const { geo, regions } = get();
    const meta: RegionProperties | undefined = geo?.allById.get(regionId);
    if (!meta) return;

    const existing = regions[regionId];
    const wasLit = existing && (existing.status === 'visited' || existing.status === 'home');
    const willBeLit = status === 'visited' || status === 'home';

    if (status === 'unexplored') {
      if (existing) {
        const next = { ...regions };
        delete next[regionId];
        set({ regions: next });
        await dbDeleteRegion(regionId);
        if (!opts?.silent) foley.playStampThud();
      }
      return;
    }

    const today = opts?.date || new Date().toISOString().slice(0, 10);
    const updated: RegionRecord = existing
      ? {
          ...existing,
          status,
          firstVisitedAt: existing.firstVisitedAt || (willBeLit ? today : undefined),
          tintColor: existing.tintColor || pickRegionWatercolor(regionId),
          updatedAt: Date.now(),
        }
      : {
          regionId,
          scope: meta.scope,
          status,
          firstVisitedAt: willBeLit ? today : undefined,
          tintColor: pickRegionWatercolor(regionId),
          signatureNote: '',
          diaryNote: '',
          visits: [],
          updatedAt: Date.now(),
        };

    const nextRegions = { ...regions, [regionId]: updated };
    set({ regions: nextRegions });
    await dbSaveRegion(updated);

    if (opts?.silent) {
      foley.playStampThud();
    } else if (!wasLit && willBeLit) {
      foley.playIlluminate();
      const totalLit = Object.values(nextRegions).filter(
        (r) => r.scope === meta.scope && (r.status === 'visited' || r.status === 'home')
      ).length;
      const latLon = `${Math.abs(meta.center[1]).toFixed(2)}°${meta.center[1] >= 0 ? 'N' : 'S'}  ${Math.abs(
        meta.center[0]
      ).toFixed(2)}°${meta.center[0] >= 0 ? 'E' : 'W'}`;
      if (bannerTimer) window.clearTimeout(bannerTimer);
      set({
        territoryBanner: {
          id: Date.now(),
          regionName: meta.shortName,
          enName: meta.enName || meta.province || meta.continent || '',
          coords: latLon,
          badgeNumber: totalLit,
        },
      });
      bannerTimer = window.setTimeout(() => {
        set({ territoryBanner: null });
      }, 2800);
    } else {
      foley.playStampThud();
    }
  },

  updateRegionMeta: async (regionId, patch) => {
    const { regions, geo } = get();
    const meta = geo?.allById.get(regionId);
    if (!meta) return;
    const base: RegionRecord = regions[regionId] || {
      regionId,
      scope: meta.scope,
      status: 'visited',
      tintColor: pickRegionWatercolor(regionId),
      visits: [],
      updatedAt: Date.now(),
    };
    const updated: RegionRecord = { ...base, ...patch, updatedAt: Date.now() };
    set({ regions: { ...regions, [regionId]: updated } });
    await dbSaveRegion(updated);
  },

  addVisitChapter: async (regionId, visitInput) => {
    const { regions, geo } = get();
    const meta = geo?.allById.get(regionId);
    const visit: TripVisit = {
      ...visitInput,
      id: `visit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };
    const base: RegionRecord = regions[regionId] || {
      regionId,
      scope: meta?.scope || 'china',
      status: 'visited',
      firstVisitedAt: visit.startDate,
      tintColor: pickRegionWatercolor(regionId),
      visits: [],
      updatedAt: Date.now(),
    };
    const updated: RegionRecord = {
      ...base,
      visits: [...base.visits, visit],
      updatedAt: Date.now(),
    };
    set({ regions: { ...regions, [regionId]: updated } });
    await dbSaveRegion(updated);
    return visit;
  },

  enterMemoryRoom: (regionId, opts) => {
    const { photos, settings, regions } = get();
    // Auto-illuminate if user jumps straight into a region's memory room
    if (!regions[regionId] || regions[regionId].status === 'unexplored' || regions[regionId].status === 'wishlist') {
      get().setRegionStatus(regionId, 'visited', { silent: true });
    }
    const regionPhotos = Object.values(photos)
      .filter((p) => p.regionId === regionId)
      .sort((a, b) => a.order - b.order);

    const coverId = regions[regionId]?.coverPhotoId;
    const coverPhoto =
      (coverId ? photos[coverId] : undefined) || regionPhotos[0] || null;

    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const sourceRect: ScreenRect = opts?.sourceRect
      ? opts.sourceRect
      : opts?.origin
      ? { left: opts.origin.x - 62, top: opts.origin.y - 46, width: 124, height: 92 }
      : { left: vw * 0.5 - 70, top: vh * 0.5 - 52, width: 140, height: 104 };

    const isFast = settings.motionMode === 'fast';
    const reduced = settings.motionMode === 'reduced';
    if (!reduced) {
      if (isFast) foley.playPortalDive(true);
      else foley.playChapterCurtain();
    }

    const syncCoverUrl =
      opts?.coverUrl ||
      getCachedBlobUrl(coverPhoto?.fullKey) ||
      getCachedBlobUrl(coverPhoto?.thumbKey) ||
      null;

    const nonce = Date.now();
    set({
      selectedRegionId: null,
      selectedAnchorPos: null,
      activeVisitId: 'all',
      activePhotoId: coverPhoto?.id || null,
      portal: {
        phase: reduced ? 'inside' : isFast ? 'entering' : 'curtain',
        regionId,
        sourceRect,
        coverUrl: syncCoverUrl,
        nonce,
      },
    });

    // Fallback resolve cover URL if not cached yet
    if (!syncCoverUrl && coverPhoto) {
      getBlobObjectUrl(coverPhoto.fullKey).then((url) => {
        if (!url) return;
        const cur = get().portal;
        if (cur.nonce === nonce && !cur.coverUrl) {
          set({ portal: { ...cur, coverUrl: url } });
        }
      });
    }
  },

  finishPortalCurtain: () => {
    const cur = get().portal;
    if (cur.phase !== 'curtain' || !cur.regionId) return;
    foley.playPortalDive(true);
    set({
      portal: { ...cur, phase: 'entering' },
    });
  },

  finishPortalEnter: () => {
    set((s) => ({
      portal: s.portal.regionId
        ? { ...s.portal, phase: 'inside' }
        : { phase: 'idle', regionId: null, nonce: s.portal.nonce },
    }));
  },

  exitMemoryRoom: (exitFromRect, coverUrl) => {
    const { portal, settings } = get();
    if (!portal.regionId) return;
    foley.playPortalAscend();
    if (settings.motionMode === 'reduced') {
      set({ portal: { phase: 'idle', regionId: null, nonce: portal.nonce } });
    } else {
      set({
        portal: {
          ...portal,
          phase: 'exiting',
          exitFromRect: exitFromRect || portal.exitFromRect,
          coverUrl: coverUrl !== undefined ? coverUrl : portal.coverUrl,
        },
      });
    }
  },

  finishPortalExit: () => {
    set((s) => ({ portal: { phase: 'idle', regionId: null, nonce: s.portal.nonce } }));
  },

  setGalleryView: (mode) => {
    foley.playBrassClick();
    set({ galleryView: mode });
  },

  setActivePhotoId: (id) => {
    if (id !== get().activePhotoId) foley.playPaperTick();
    set({ activePhotoId: id });
  },

  setActiveVisitId: (id) => {
    foley.playBrassClick();
    const { portal, photos } = get();
    const filtered = Object.values(photos)
      .filter((p) => p.regionId === portal.regionId && (id === 'all' || p.visitId === id))
      .sort((a, b) => a.order - b.order);
    set({
      activeVisitId: id,
      activePhotoId: filtered[0]?.id || null,
    });
  },

  addPhotoToRegion: async (regionId, file, opts) => {
    const { photos, regions, settings, geo } = get();
    const processed = await processImageFile(file);
    const existingList = Object.values(photos).filter((p) => p.regionId === regionId);
    const pid = `photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const regionMeta = geo?.allById.get(regionId);

    const photo: MemoryPhoto = {
      id: pid,
      regionId,
      visitId: opts?.visitId,
      thumbKey: `${pid}_thumb`,
      fullKey: `${pid}_full`,
      width: processed.width,
      height: processed.height,
      frameStyle: opts?.frameStyle || settings.defaultFrameStyle,
      washiStyle: pickWashiStyle(pid),
      tiltDeg: Number((((existingList.length % 5) - 2) * 1.15).toFixed(2)),
      caption: opts?.caption || cleanName || `${regionMeta?.shortName || '旅途'}记忆`,
      storyBack: opts?.storyBack || '',
      takenAt: processed.takenAt || new Date().toISOString().slice(0, 10),
      gps: processed.gps,
      exif: processed.exif,
      palette: processed.palette,
      order: existingList.length,
      createdAt: Date.now(),
    };

    await dbSavePhotoWithBlobs(photo, processed.thumbBlob, processed.fullBlob);

    // Ensure region is marked visited & set cover photo if empty
    const curRegion = regions[regionId];
    if (!curRegion || curRegion.status === 'unexplored' || curRegion.status === 'wishlist') {
      await get().setRegionStatus(regionId, 'visited', { silent: true, date: photo.takenAt });
    }
    const latestRegion = get().regions[regionId];
    if (latestRegion && !latestRegion.coverPhotoId) {
      await get().updateRegionMeta(regionId, { coverPhotoId: photo.id });
    }

    set((s) => ({
      photos: { ...s.photos, [photo.id]: photo },
      activePhotoId: s.portal.regionId === regionId && !s.activePhotoId ? photo.id : s.activePhotoId,
    }));

    return photo;
  },

  updatePhoto: async (photoId, patch) => {
    const cur = get().photos[photoId];
    if (!cur) return;
    const updated: MemoryPhoto = { ...cur, ...patch };
    set((s) => ({ photos: { ...s.photos, [photoId]: updated } }));
    await dbSavePhoto(updated);
  },

  deletePhoto: async (photoId) => {
    const { photos, regions } = get();
    const cur = photos[photoId];
    if (!cur) return;
    await dbDeletePhoto(cur);
    const nextPhotos = { ...photos };
    delete nextPhotos[photoId];

    const remaining = Object.values(nextPhotos)
      .filter((p) => p.regionId === cur.regionId)
      .sort((a, b) => a.order - b.order);

    const reg = regions[cur.regionId];
    if (reg && reg.coverPhotoId === photoId) {
      await get().updateRegionMeta(cur.regionId, { coverPhotoId: remaining[0]?.id });
    }
    set((s) => ({
      photos: nextPhotos,
      activePhotoId: s.activePhotoId === photoId ? remaining[0]?.id || null : s.activePhotoId,
    }));
    foley.playStampThud();
  },

  applyFrameStyleToRegion: async (regionId, style) => {
    const { photos } = get();
    const list = Object.values(photos).filter((p) => p.regionId === regionId);
    const next = { ...photos };
    for (const p of list) {
      const updated = { ...p, frameStyle: style };
      next[p.id] = updated;
      await dbSavePhoto(updated);
    }
    set({ photos: next });
    foley.playBrassClick();
  },

  updateSettings: async (patch) => {
    const next = { ...get().settings, ...patch };
    foley.setEnabled(next.soundEnabled);
    set({ settings: next });
    await dbSaveSettings(next);
  },

  setSettingsOpen: (open) => {
    foley.playBrassClick();
    set({ settingsOpen: open });
  },

  setPassportOpen: (open) => {
    foley.playPageFlip();
    set({ passportOpen: open });
  },

  setSearchOpen: (open) => {
    if (open) foley.playBrassClick();
    set({ searchOpen: open });
  },

  openImportModal: (files = []) => {
    foley.playBrassClick();
    set({ importModalOpen: true, pendingImportFiles: files, settingsOpen: false });
  },

  closeImportModal: () => {
    set({ importModalOpen: false, pendingImportFiles: [] });
  },

  setReplayState: (patch) => {
    set(patch);
  },

  loadDemoData: async () => {
    const installed = await installBuiltinPresetToDb();
    if (!installed) {
      get().showToast('未找到内置旅行档案 preset.json', 'warn');
      return;
    }
    set({
      regions: installed.regions,
      photos: installed.photos,
      selectedRegionId: null,
      portal: { phase: 'idle', regionId: null, nonce: Date.now() },
    });
    get().showToast(
      `已恢复内置个人旅行档案（共 ${Object.keys(installed.photos).length} 段回忆）`,
      'success'
    );
  },

  clearAllMemories: async () => {
    await dbClearAllData();
    await dbSetInitialized(true);
    set({
      regions: {},
      photos: {},
      selectedRegionId: null,
      portal: { phase: 'idle', regionId: null, nonce: Date.now() },
    });
    get().showToast('已清空全部记录，现在开启属于你的空白世界图鉴', 'warm');
  },

  replaceFromBackup: (regions, photos, settings) => {
    set((s) => ({
      regions,
      photos,
      settings: settings ? { ...s.settings, ...settings } : s.settings,
      selectedRegionId: null,
      portal: { phase: 'idle', regionId: null, nonce: Date.now() },
    }));
  },

  showToast: (text, tone = 'warm') => {
    if (toastTimer) window.clearTimeout(toastTimer);
    set({ toast: { id: Date.now(), text, tone } });
    toastTimer = window.setTimeout(() => {
      set({ toast: null });
    }, 3400);
  },

  dismissBanner: () => set({ territoryBanner: null }),
}));
