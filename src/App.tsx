import React, { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  Check,
  Paintbrush,
  Search,
  Settings,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAtlasStore } from './store/useAtlasStore';
import { WorldGlobeStage } from './components/WorldGlobeStage';
import { ChinaMapStage } from './components/ChinaMapStage';
import { RegionAnchorCard } from './components/RegionAnchorCard';
import { PortalTransition } from './components/PortalTransition';
import { MemoryRoom } from './components/MemoryRoom';
import { TimelineReplay } from './components/TimelineReplay';
import { SettingsModal } from './components/SettingsModal';
import { PhotoImportModal } from './components/PhotoImportModal';
import { PassportDrawer } from './components/PassportDrawer';
import { SearchCompass } from './components/SearchCompass';
import { STATUS_META, type RegionStatus } from './types/atlas';

export const App: React.FC = () => {
  const ready = useAtlasStore((s) => s.ready);
  const loadError = useAtlasStore((s) => s.loadError);
  const geo = useAtlasStore((s) => s.geo);
  const scope = useAtlasStore((s) => s.scope);
  const regions = useAtlasStore((s) => s.regions);
  const settings = useAtlasStore((s) => s.settings);
  const portal = useAtlasStore((s) => s.portal);
  const bulkPaintMode = useAtlasStore((s) => s.bulkPaintMode);
  const bulkPaintStatus = useAtlasStore((s) => s.bulkPaintStatus);
  const territoryBanner = useAtlasStore((s) => s.territoryBanner);
  const toast = useAtlasStore((s) => s.toast);

  const bootstrap = useAtlasStore((s) => s.bootstrap);
  const setScope = useAtlasStore((s) => s.setScope);
  const setBulkPaintMode = useAtlasStore((s) => s.setBulkPaintMode);
  const setBulkPaintStatus = useAtlasStore((s) => s.setBulkPaintStatus);
  const setSearchOpen = useAtlasStore((s) => s.setSearchOpen);
  const setPassportOpen = useAtlasStore((s) => s.setPassportOpen);
  const setSettingsOpen = useAtlasStore((s) => s.setSettingsOpen);
  const updateSettings = useAtlasStore((s) => s.updateSettings);
  const openImportModal = useAtlasStore((s) => s.openImportModal);
  const selectRegion = useAtlasStore((s) => s.selectRegion);

  const [globalFileDrag, setGlobalFileDrag] = useState(false);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  // Global keyboard shortcuts (Ctrl+K search, M toggle scope, ESC close panels)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = useAtlasStore.getState();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        st.setSearchOpen(!st.searchOpen);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        if (st.searchOpen) st.setSearchOpen(false);
        else if (st.importModalOpen) st.closeImportModal();
        else if (st.settingsOpen) st.setSettingsOpen(false);
        else if (st.passportOpen) st.setPassportOpen(false);
        else if (st.bulkPaintMode) st.setBulkPaintMode(false);
        else if (st.selectedRegionId) st.selectRegion(null, null);
      } else if (
        (e.key === 'm' || e.key === 'M') &&
        st.portal.phase === 'idle' &&
        !st.searchOpen &&
        !st.settingsOpen &&
        !st.importModalOpen
      ) {
        st.setScope(st.scope === 'world' ? 'china' : 'world');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const counters = useMemo(() => {
    const chinaLit = Object.values(regions).filter(
      (r) => r.scope === 'china' && (r.status === 'visited' || r.status === 'home')
    ).length;
    const worldExplicit = Object.values(regions).filter(
      (r) => r.scope === 'world' && (r.status === 'visited' || r.status === 'home')
    ).length;
    const worldLit =
      worldExplicit + (chinaLit > 0 && !regions['WORLD:CN'] ? 1 : 0);
    return {
      chinaLit,
      chinaTotal: geo?.chinaCities.length || 370,
      worldLit,
      worldTotal: geo?.worldFeatures.length || 233,
    };
  }, [regions, geo]);

  const inMemoryRoom = portal.phase === 'inside';

  const handleGlobalDrop = (e: React.DragEvent) => {
    if (inMemoryRoom) return;
    e.preventDefault();
    setGlobalFileDrag(false);
    const files = Array.from(e.dataTransfer.files || []).filter((f) =>
      f.type.startsWith('image/')
    );
    if (files.length > 0) {
      openImportModal(files);
    }
  };

  if (!ready) {
    return (
      <div className="atlas-root oak-desk-bg">
        <div className="boot-paper-card">
          <div className="boot-compass-ring" />
          <h1>旅迹 · ATLAS</h1>
          <p>正在铺展原木书桌与离线地理图卷…</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="atlas-root oak-desk-bg">
        <div className="boot-paper-card">
          <h1>图鉴载入异常</h1>
          <p>{loadError}</p>
        </div>
      </div>
    );
  }

  const paintChoices: RegionStatus[] = ['visited', 'home', 'wishlist', 'transit', 'unexplored'];

  return (
    <div
      className="atlas-root oak-desk-bg"
      onDragOver={(e) => {
        if (!inMemoryRoom && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setGlobalFileDrag(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalFileDrag(false);
      }}
      onDrop={handleGlobalDrop}
    >
      {/* Subtle sunlit morning leaf shadow cast gently across upper-left of the oak table */}
      <div className="sunlit-leaf-shadow" aria-hidden="true" />

      {/* MAP VIEWPORT (gently zooms on curtain dive, then slides aside on oak desk) */}
      <div
        className={`atlas-map-viewport ${
          portal.phase === 'curtain'
            ? 'is-curtain-dive'
            : portal.phase === 'entering' || portal.phase === 'inside'
            ? 'is-pushed-aside'
            : ''
        }`}
      >
        {/* TOP HUD BAR */}
        <header className="atlas-top-hud">
          <div className="hud-left-cluster">
            <div className="brand-wordmark" onClick={() => selectRegion(null, null)}>
              <span className="brand-zh">旅迹</span>
              <span className="brand-dot">·</span>
              <span className="brand-en">ATLAS</span>
            </div>

            <div className="wood-glass-pill scope-switcher" role="tablist" aria-label="地图视角切换">
              <button
                type="button"
                role="tab"
                aria-selected={scope === 'world'}
                className={`scope-pill-btn ${scope === 'world' ? 'active' : ''}`}
                onClick={() => setScope('world')}
              >
                3D 世界
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scope === 'china'}
                className={`scope-pill-btn ${scope === 'china' ? 'active' : ''}`}
                onClick={() => setScope('china')}
              >
                中国详图
              </button>
            </div>

            <div className="wood-stat-chip" title="点击打开旅者护照查看完整统计" onClick={() => setPassportOpen(true)}>
              {scope === 'world'
                ? `${counters.worldLit} / ${counters.worldTotal} 国`
                : `${counters.chinaLit} / ${counters.chinaTotal} 城`}
            </div>
          </div>

          <div className="wood-glass-pill hud-right-tools">
            <button
              type="button"
              className={`hud-tool-btn ${bulkPaintMode ? 'active' : ''}`}
              onClick={() => setBulkPaintMode(!bulkPaintMode)}
              title="批量点亮画笔（快速连续勾选去过的地方）"
              aria-label="批量点亮画笔"
            >
              <Paintbrush size={16} />
            </button>
            <button
              type="button"
              className="hud-tool-btn"
              onClick={() => setSearchOpen(true)}
              title="搜索瞬移 (Ctrl + K)"
              aria-label="搜索瞬移"
            >
              <Search size={16} />
            </button>
            <button
              type="button"
              className="hud-tool-btn"
              onClick={() => setPassportOpen(true)}
              title="旅者护照与邮戳簿"
              aria-label="旅者护照"
            >
              <BookMarked size={16} />
            </button>
            <button
              type="button"
              className="hud-tool-btn"
              onClick={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
              title={settings.soundEnabled ? '静音拟音声效' : '开启拟音声效'}
              aria-label="音效开关"
            >
              {settings.soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
            <button
              type="button"
              className="hud-tool-btn"
              onClick={() => setSettingsOpen(true)}
              title="设置、照片导入与本地备份"
              aria-label="设置"
            >
              <Settings size={16} />
            </button>
          </div>
        </header>

        {/* Bulk Paint Mode floating stationery palette */}
        {bulkPaintMode && (
          <div className="bulk-paint-tray" role="toolbar" aria-label="批量点亮画笔工具栏">
            <span className="bulk-tray-label">水彩画笔模式：直接点击地图连续标记</span>
            <div className="bulk-tray-pills">
              {paintChoices.map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`status-chip ${bulkPaintStatus === st ? 'active' : ''}`}
                  onClick={() => setBulkPaintStatus(st)}
                >
                  {st === 'unexplored' ? '擦除' : STATUS_META[st].shortLabel}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn-walnut-primary small"
              onClick={() => setBulkPaintMode(false)}
            >
              <Check size={13} />
              <span>完成</span>
            </button>
          </div>
        )}

        {/* Active Dual-Scale Map Canvas */}
        {scope === 'world' ? <WorldGlobeStage /> : <ChinaMapStage />}

        {/* Washi-Taped Region Anchor Floating Card */}
        {!bulkPaintMode && <RegionAnchorCard />}

        {/* Bottom Sunlit Wooden Timeline Bar & Journey Replay */}
        <TimelineReplay />
      </div>

      {/* Ceremonial Territory Illuminated Banner (restrained game discovery homage) */}
      {territoryBanner && (
        <div className="territory-banner" key={territoryBanner.id} aria-live="polite">
          <div className="tb-rule" />
          <div className="tb-eyebrow">TERRITORY ILLUMINATED</div>
          <div className="tb-name">
            {territoryBanner.regionName}
            {territoryBanner.enName ? ` · ${territoryBanner.enName}` : ''}
          </div>
          <div className="tb-coords">
            {territoryBanner.coords} · NO. {String(territoryBanner.badgeNumber).padStart(2, '0')}
          </div>
          <div className="tb-rule" />
        </div>
      )}

      {/* Papercraft Portal Dive Transition Overlay */}
      <PortalTransition />

      {/* Fullscreen City/Country Memory Exhibition & Traveler's Notebook Room */}
      <MemoryRoom />

      {/* Global Overlays & Drawers */}
      <SettingsModal />
      <PhotoImportModal />
      <PassportDrawer />
      <SearchCompass />

      {/* Global Drag-and-Drop Photo Import Veil */}
      {globalFileDrag && !inMemoryRoom && (
        <div className="global-drop-veil" onClick={() => setGlobalFileDrag(false)}>
          <div className="global-drop-card">
            <Upload size={28} />
            <h3>松手释放旅途照片</h3>
            <p>将在本地读取 EXIF GPS 坐标，自动定位所属国家或中国城市并点亮</p>
          </div>
        </div>
      )}

      {/* Subtle Warm Cotton-Paper Toast Notice */}
      {toast && (
        <div className={`atlas-toast tone-${toast.tone || 'warm'}`} key={toast.id} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
};

export default App;
