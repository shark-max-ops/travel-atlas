import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  ImagePlus,
  Layers,
  Maximize2,
  Plus,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import { useAtlasStore } from '../store/useAtlasStore';
import { FRAME_STYLES, WASHI_STYLES, type FrameStyle, type MemoryPhoto } from '../types/atlas';
import { PhotoFrame } from './PhotoFrame';
import { MiniMapClipping, VintagePostmark } from './MiniRegionStamp';
import { exportMemoryPostcardPng } from './PostcardExporter';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { getBlobObjectUrl } from '../storage/db';
import { foley } from '../audio/foleySynth';

const PolaroidSticker: React.FC<{
  photo: MemoryPhoto;
  active: boolean;
  onSelect: () => void;
  onCycleWashi: () => void;
}> = ({ photo, active, onSelect, onCycleWashi }) => {
  const thumbUrl = useBlobUrl(photo.thumbKey);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    if (active && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [active]);

  return (
    <div
      ref={cardRef}
      className={`scrap-polaroid ${active ? 'is-active' : ''}`}
      style={{ transform: `rotate(${photo.tiltDeg}deg)` }}
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelect();
      }}
    >
      <button
        type="button"
        className={`washi-strip washi-${photo.washiStyle} scrap-polaroid-tape`}
        onClick={(e) => {
          e.stopPropagation();
          onCycleWashi();
        }}
        title="点击切换和纸胶带花色"
        aria-label="切换和纸胶带花色"
      />
      <div className="scrap-polaroid-pic">
        {thumbUrl ? <img src={thumbUrl} alt={photo.caption} draggable={false} /> : <div className="scrap-pic-placeholder" />}
        {photo.mediaType === 'video' && (
          <span className="scrap-video-badge">
            ▶ {photo.durationSec ? `0:${String(Math.round(photo.durationSec)).padStart(2, '0')}` : '视频'}
          </span>
        )}
      </div>
      <div className="scrap-polaroid-label">
        <span>{photo.caption || '旅途一隅'}</span>
      </div>
    </div>
  );
};

export const MemoryRoom: React.FC = () => {
  const portal = useAtlasStore((s) => s.portal);
  const geo = useAtlasStore((s) => s.geo);
  const regions = useAtlasStore((s) => s.regions);
  const photosMap = useAtlasStore((s) => s.photos);
  const galleryView = useAtlasStore((s) => s.galleryView);
  const activePhotoId = useAtlasStore((s) => s.activePhotoId);
  const activeVisitId = useAtlasStore((s) => s.activeVisitId);

  const exitMemoryRoom = useAtlasStore((s) => s.exitMemoryRoom);
  const enterMemoryRoom = useAtlasStore((s) => s.enterMemoryRoom);
  const setGalleryView = useAtlasStore((s) => s.setGalleryView);
  const setActivePhotoId = useAtlasStore((s) => s.setActivePhotoId);
  const setActiveVisitId = useAtlasStore((s) => s.setActiveVisitId);
  const addPhotoToRegion = useAtlasStore((s) => s.addPhotoToRegion);
  const updatePhoto = useAtlasStore((s) => s.updatePhoto);
  const deletePhoto = useAtlasStore((s) => s.deletePhoto);
  const applyFrameStyleToRegion = useAtlasStore((s) => s.applyFrameStyleToRegion);
  const updateRegionMeta = useAtlasStore((s) => s.updateRegionMeta);
  const addVisitChapter = useAtlasStore((s) => s.addVisitChapter);
  const showToast = useAtlasStore((s) => s.showToast);

  const [flipped, setFlipped] = useState(false);
  const [loupeZoom, setLoupeZoom] = useState(1);
  const [addingChapter, setAddingChapter] = useState(false);
  const [chapterTitle, setChapterTitle] = useState('');
  const [chapterDate, setChapterDate] = useState(new Date().toISOString().slice(0, 10));
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pageTurn, setPageTurn] = useState<{ dir: 'next' | 'prev'; nonce: number } | null>(null);
  const [photoStep, setPhotoStep] = useState<{ dir: 'next' | 'prev'; nonce: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wheelLockRef = useRef<number>(0);
  const turnTimerRef = useRef<number | null>(null);
  const stepTimerRef = useRef<number | null>(null);

  const regionId = portal.regionId;
  const meta = regionId && geo ? geo.allById.get(regionId) : null;
  const regionFeature =
    regionId && geo
      ? meta?.scope === 'china'
        ? geo.chinaById.get(regionId) || null
        : geo.worldById.get(regionId) || null
      : null;
  const record = regionId ? regions[regionId] : undefined;

  const regionPhotos = useMemo(() => {
    if (!regionId) return [];
    return Object.values(photosMap)
      .filter((p) => p.regionId === regionId && (activeVisitId === 'all' || p.visitId === activeVisitId))
      .sort((a, b) => a.order - b.order);
  }, [photosMap, regionId, activeVisitId]);

  const activeIndex = useMemo(() => {
    if (!activePhotoId) return 0;
    const idx = regionPhotos.findIndex((p) => p.id === activePhotoId);
    return idx >= 0 ? idx : 0;
  }, [regionPhotos, activePhotoId]);

  const activePhoto: MemoryPhoto | null = regionPhotos[activeIndex] || null;

  // Compute next visited destination in chronological order for fast-travel ("下一站")
  const nextStop = useMemo(() => {
    if (!regionId || !geo) return null;
    const lit = Object.values(regions)
      .filter((r) => r.scope === meta?.scope && (r.status === 'visited' || r.status === 'home'))
      .sort((a, b) => (a.firstVisitedAt || '').localeCompare(b.firstVisitedAt || ''));
    if (lit.length <= 1) return null;
    const curIdx = lit.findIndex((r) => r.regionId === regionId);
    const nextRec = lit[(curIdx + 1) % lit.length];
    const nextMeta = geo.allById.get(nextRec.regionId);
    return nextMeta || null;
  }, [regions, regionId, meta, geo]);

  const triggerPageTurn = (dir: 'next' | 'prev', playSound = true) => {
    if (playSound) foley.playPageFlip();
    setPageTurn({ dir, nonce: Date.now() });
    if (turnTimerRef.current) window.clearTimeout(turnTimerRef.current);
    turnTimerRef.current = window.setTimeout(() => setPageTurn(null), 400);
  };

  const stepPhoto = (delta: 1 | -1, withPaperTurn = false) => {
    if (regionPhotos.length <= 1) return;
    const nextIdx = (activeIndex + delta + regionPhotos.length) % regionPhotos.length;
    const target = regionPhotos[nextIdx];
    const dir: 'next' | 'prev' = delta > 0 ? 'next' : 'prev';
    setActivePhotoId(target.id);
    setPhotoStep({ dir, nonce: Date.now() });
    if (stepTimerRef.current) window.clearTimeout(stepTimerRef.current);
    stepTimerRef.current = window.setTimeout(() => setPhotoStep(null), 280);
    if (withPaperTurn) {
      triggerPageTurn(dir, true);
    } else {
      foley.playPaperTick();
    }
  };

  const selectChapterWithTurn = (visitId: string | 'all') => {
    if (visitId === activeVisitId) return;
    const orderList = ['all', ...(record?.visits || []).map((v) => v.id)];
    const prevIdx = orderList.indexOf(activeVisitId);
    const nextIdx = orderList.indexOf(visitId);
    const dir: 'next' | 'prev' = nextIdx >= prevIdx ? 'next' : 'prev';
    setActiveVisitId(visitId);
    triggerPageTurn(dir, true);
  };

  const handleHeroWheel = (e: React.WheelEvent) => {
    if (regionPhotos.length <= 1) return;
    const dominant = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(dominant) < 16) return;
    const now = performance.now();
    if (now - wheelLockRef.current < 320) return;
    wheelLockRef.current = now;
    stepPhoto(dominant > 0 ? 1 : -1, true);
  };

  useEffect(() => {
    return () => {
      if (turnTimerRef.current) window.clearTimeout(turnTimerRef.current);
      if (stepTimerRef.current) window.clearTimeout(stepTimerRef.current);
    };
  }, []);

  // Reset flip & loupe zoom when changing photo or city
  useEffect(() => {
    setFlipped(false);
    setLoupeZoom(1);
  }, [activePhoto?.id, regionId]);

  const triggerExitRoom = async () => {
    const targetEl = document.querySelector('[data-portal-target="hero-photo"]') as HTMLElement | null;
    const r = targetEl?.getBoundingClientRect();
    const exitRect = r
      ? { left: r.left, top: r.top, width: r.width, height: r.height }
      : undefined;
    const activeUrl = activePhoto ? await getBlobObjectUrl(activePhoto.fullKey) : null;
    exitMemoryRoom(exitRect, activeUrl);
  };

  // Keyboard shortcuts inside Memory Room: Arrows, F to flip, Esc to return
  useEffect(() => {
    if (portal.phase !== 'inside') return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        triggerExitRoom();
      } else if (e.key === 'f' || e.key === 'F') {
        if (activePhoto) {
          e.preventDefault();
          foley.playPageFlip();
          setFlipped((v) => !v);
        }
      } else if (e.key === 'ArrowLeft' && regionPhotos.length > 1) {
        e.preventDefault();
        stepPhoto(-1, true);
      } else if (e.key === 'ArrowRight' && regionPhotos.length > 1) {
        e.preventDefault();
        stepPhoto(1, true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [portal.phase, activePhoto, regionPhotos, activeIndex]);

  if (portal.phase === 'idle') return null;
  if (!meta || !regionId) return null;

  const isMorphing =
    portal.phase === 'curtain' ||
    portal.phase === 'entering' ||
    portal.phase === 'exiting';

  const handleFilesSelected = async (files: FileList | File[]) => {
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (arr.length === 0) return;
    setUploading(true);
    try {
      let lastId: string | null = null;
      for (const f of arr) {
        const added = await addPhotoToRegion(regionId, f, {
          visitId: activeVisitId === 'all' ? undefined : activeVisitId,
        });
        lastId = added.id;
      }
      if (lastId) setActivePhotoId(lastId);
      foley.playPageFlip();
      showToast(`已将 ${arr.length} 张照片装裱进「${meta.shortName}」手账`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '照片处理失败', 'warn');
    } finally {
      setUploading(false);
    }
  };

  const handleCycleWashi = (p: MemoryPhoto) => {
    const idx = WASHI_STYLES.findIndex((w) => w.id === p.washiStyle);
    const next = WASHI_STYLES[(idx + 1) % WASHI_STYLES.length].id;
    foley.playPaperTick();
    updatePhoto(p.id, { washiStyle: next });
  };

  const handleCreateChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chapterTitle.trim()) return;
    const created = await addVisitChapter(regionId, {
      title: chapterTitle.trim(),
      startDate: chapterDate,
    });
    setActiveVisitId(created.id);
    setChapterTitle('');
    setAddingChapter(false);
    showToast(`已创建重游篇章「${created.title}」`, 'success');
  };

  const handleExportPostcard = async () => {
    if (!activePhoto) return;
    try {
      foley.playBrassClick();
      await exportMemoryPostcardPng(activePhoto, meta);
      showToast('高清带框纪念明信片 PNG 已保存到本地', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '明信片导出失败', 'warn');
    }
  };

  const ambientTint = activePhoto?.palette[0] || record?.tintColor || '#C97B5D';
  const ambientSecondary = activePhoto?.palette[1] || record?.tintColor || '#B5925B';

  return (
    <section
      key={`room_${portal.nonce}`}
      className={`memory-room-shell phase-${portal.phase} ${
        dragOver ? 'is-drag-over' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) {
          handleFilesSelected(e.dataTransfer.files);
        }
      }}
      style={
        {
          '--room-ambient': ambientTint,
          '--room-ambient-2': ambientSecondary,
        } as React.CSSProperties
      }
      aria-label={`${meta.shortName} 记忆展厅`}
    >
      {/* Dual-tone photo-tinted sunlit atmosphere layered gently over the warm oak desk */}
      <div className="room-ambient-wash" aria-hidden="true" />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* TOP BAR: Return pill + Trip Chapters + View Mode Toggle + Fast-Travel Next Stop */}
      <header className="room-top-bar">
        <div className="wood-glass-pill room-nav-pill">
          <button
            type="button"
            className="pill-action-btn"
            onClick={() => triggerExitRoom()}
            title="返回地图 (ESC)"
          >
            <ArrowLeft size={14} />
            <span>返回地图</span>
          </button>

          <span className="pill-divider" />

          <div className="chapter-tabs">
            <button
              type="button"
              className={`chapter-tab ${activeVisitId === 'all' ? 'active' : ''}`}
              onClick={() => selectChapterWithTurn('all')}
            >
              全部 ({Object.values(photosMap).filter((p) => p.regionId === regionId).length})
            </button>
            {(record?.visits || []).map((v) => (
              <button
                key={v.id}
                type="button"
                className={`chapter-tab ${activeVisitId === v.id ? 'active' : ''}`}
                onClick={() => selectChapterWithTurn(v.id)}
              >
                {v.title}
              </button>
            ))}
            <button
              type="button"
              className="chapter-tab add-chapter-btn"
              onClick={() => setAddingChapter((s) => !s)}
              title="记录重游新篇章"
            >
              <Plus size={12} />
              <span>篇章</span>
            </button>
          </div>
        </div>

        <div className="wood-glass-pill room-view-pill">
          <button
            type="button"
            className={`view-mode-btn ${galleryView === 'scrapbook' ? 'active' : ''}`}
            onClick={() => setGalleryView('scrapbook')}
          >
            <BookOpen size={13} />
            <span>手账摊开</span>
          </button>
          <button
            type="button"
            className={`view-mode-btn ${galleryView === 'corridor' ? 'active' : ''}`}
            onClick={() => setGalleryView('corridor')}
          >
            <Layers size={13} />
            <span>3D 回廊</span>
          </button>
          <button
            type="button"
            className={`view-mode-btn ${galleryView === 'loupe' ? 'active' : ''}`}
            onClick={() => setGalleryView('loupe')}
          >
            <Maximize2 size={13} />
            <span>精赏灯箱</span>
          </button>

          <span className="pill-divider" />

          <button
            type="button"
            className="pill-action-btn accent"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            <ImagePlus size={14} />
            <span>{uploading ? '装裱中…' : '添照片'}</span>
          </button>

          {nextStop && (
            <>
              <span className="pill-divider" />
              <button
                type="button"
                className="pill-action-btn"
                onClick={() => enterMemoryRoom(nextStop.id)}
                title={`星图跃迁至 ${nextStop.shortName}`}
              >
                <span>下一站 · {nextStop.shortName}</span>
                <ArrowRight size={13} />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Inline chapter creation popover */}
      {addingChapter && (
        <form className="chapter-creator-bar" onSubmit={handleCreateChapter}>
          <input
            type="text"
            placeholder="例如：2025.10 深秋重游"
            value={chapterTitle}
            onChange={(e) => setChapterTitle(e.target.value)}
            autoFocus
          />
          <input
            type="date"
            value={chapterDate}
            onChange={(e) => setChapterDate(e.target.value)}
          />
          <button type="submit" className="btn-walnut-primary small">
            创建篇章
          </button>
          <button
            type="button"
            className="btn-paper-ghost small"
            onClick={() => setAddingChapter(false)}
          >
            取消
          </button>
        </form>
      )}

      {/* MAIN GALLERY BODY */}
      <main className={`room-main-stage mode-${galleryView}`}>
        {/* MODE 1: SCRAPBOOK SPREAD (Left Hero Wood Frame × Right Open Traveler's Notebook) */}
        {galleryView === 'scrapbook' && (
          <div className="scrapbook-split-layout">
            {/* LEFT: Hero Framed Photograph (supports mouse-wheel / trackpad flick & arrow buttons) */}
            <div className="scrapbook-left-hero" onWheel={handleHeroWheel}>
              {activePhoto ? (
                <div className="hero-frame-nav-wrap">
                  {regionPhotos.length > 1 && (
                    <button
                      type="button"
                      className="frame-arrow-btn prev"
                      onClick={() => stepPhoto(-1, true)}
                      aria-label="上一张照片"
                      title="上一张 (← 或滚轮)"
                    >
                      <ChevronLeft size={18} />
                    </button>
                  )}

                  <div
                    key={photoStep ? `step_${photoStep.nonce}` : 'step_idle'}
                    className={`hero-frame-motion-slot ${
                      photoStep ? `step-${photoStep.dir}` : ''
                    }`}
                  >
                    <PhotoFrame
                      photo={activePhoto}
                      meta={meta}
                      isCover={record?.coverPhotoId === activePhoto.id}
                      flipped={flipped}
                      onToggleFlip={() => setFlipped((f) => !f)}
                      onUpdate={(patch) => updatePhoto(activePhoto.id, patch)}
                      onSetCover={() => {
                        updateRegionMeta(regionId, { coverPhotoId: activePhoto.id });
                        showToast('已设为该地封面照片', 'success');
                      }}
                      onDelete={() => deletePhoto(activePhoto.id)}
                      isHeroTarget
                      hideImageForMorph={isMorphing && Boolean(portal.coverUrl)}
                    />
                  </div>

                  {regionPhotos.length > 1 && (
                    <button
                      type="button"
                      className="frame-arrow-btn next"
                      onClick={() => stepPhoto(1, true)}
                      aria-label="下一张照片"
                      title="下一张 (→ 或滚轮)"
                    >
                      <ChevronRight size={18} />
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className="empty-frame-invite"
                  data-portal-target="hero-photo"
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') fileInputRef.current?.click();
                  }}
                >
                  <div className="empty-frame-mat">
                    <Sparkles size={26} className="empty-frame-icon" />
                    <h3>为「{meta.shortName}」装裱第一张记忆</h3>
                    <p>拖拽照片到这里，或点击选择本地照片（自动保留原图比例与 EXIF 信息）</p>
                    <span className="btn-walnut-primary small">选择照片入框</span>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT: Open Saddle-Brown Leather Traveler's Notebook with Brass Binder Clip & Leather Bookmark Tabs */}
            <div className="traveler-notebook-wrap">
              {/* Realistic Brass Wire Binder Clip at top-left edge */}
              <div className="brass-binder-clip" aria-hidden="true">
                <div className="clip-wire-loop" />
                <div className="clip-body" />
              </div>

              {/* Right-Edge Stitched Leather / Cloth Chapter Bookmark Tabs */}
              {(() => {
                const visits = record?.visits || [];
                const ribbonPalette = ['tab-walnut', 'tab-terracotta', 'tab-sage', 'tab-indigo', 'tab-ochre'];
                const activeIdx =
                  activeVisitId === 'all'
                    ? 0
                    : Math.max(1, visits.findIndex((v) => v.id === activeVisitId) + 1);
                const activeRibbonTone = ribbonPalette[activeIdx % ribbonPalette.length];
                const shortLabel = (title: string) =>
                  title.replace(/^\d{4}\.\d{2}\s*/, '').slice(0, 6);

                return (
                  <>
                    <nav className="notebook-bookmark-tabs" aria-label="手账篇章书签">
                      <button
                        type="button"
                        className={`nb-bookmark-tab tab-walnut ${activeVisitId === 'all' ? 'is-active' : ''}`}
                        onClick={() => selectChapterWithTurn('all')}
                        title="查看全部篇章"
                      >
                        <span className="nb-tab-text">全卷</span>
                      </button>
                      {visits.map((v, idx) => (
                        <button
                          key={v.id}
                          type="button"
                          className={`nb-bookmark-tab ${ribbonPalette[(idx + 1) % ribbonPalette.length]} ${
                            activeVisitId === v.id ? 'is-active' : ''
                          }`}
                          onClick={() => selectChapterWithTurn(v.id)}
                          title={v.title}
                        >
                          <span className="nb-tab-text">{shortLabel(v.title)}</span>
                        </button>
                      ))}
                    </nav>

                    {/* Woven silk bookmark ribbon hanging below center spine */}
                    <div
                      className={`notebook-silk-ribbon ${activeRibbonTone}`}
                      aria-hidden="true"
                    />
                  </>
                );
              })()}

              <div className="traveler-notebook-cover">
                <div className="notebook-spread-pages">
                  {/* Restrained 3D Cotton-Paper Leaf Turn Overlay */}
                  {pageTurn && (
                    <div
                      key={pageTurn.nonce}
                      className={`notebook-turn-leaf dir-${pageTurn.dir}`}
                      aria-hidden="true"
                    />
                  )}

                  {/* Left fine-grid page: Polaroids taped with Washi Tape */}
                  <div className="notebook-page page-left">
                    <div className="notebook-page-heading">
                      <span className="nb-city-title">{meta.shortName}</span>
                      <span className="nb-city-sub">
                        {regionPhotos.length > 0
                          ? `${String(activeIndex + 1).padStart(2, '0')} / ${String(
                              regionPhotos.length
                            ).padStart(2, '0')}`
                          : meta.enName || meta.province || meta.continent}
                      </span>
                    </div>

                    {regionPhotos.length > 0 ? (
                      <div className="notebook-polaroid-scroll">
                        <div className="scrap-polaroid-grid">
                          {regionPhotos.map((p, idx) => (
                            <PolaroidSticker
                              key={p.id}
                              photo={p}
                              active={p.id === activePhoto?.id}
                              onSelect={() => {
                                if (p.id === activePhoto?.id) return;
                                const dir: 'next' | 'prev' = idx >= activeIndex ? 'next' : 'prev';
                                setActivePhotoId(p.id);
                                setPhotoStep({ dir, nonce: Date.now() });
                                if (stepTimerRef.current) window.clearTimeout(stepTimerRef.current);
                                stepTimerRef.current = window.setTimeout(() => setPhotoStep(null), 280);
                                foley.playPaperTick();
                              }}
                              onCycleWashi={() => handleCycleWashi(p)}
                            />
                          ))}
                          <button
                            type="button"
                            className="scrap-add-card"
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Plus size={18} />
                            <span>贴入新照片</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="notebook-empty-hint">
                        <p>这一页方格棉纸还空着。</p>
                        <button
                          type="button"
                          className="btn-paper-ghost small"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <ImagePlus size={13} />
                          <span>贴入第一张拍立得</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Notebook center fold gutter */}
                  <div className="notebook-spine-crease" aria-hidden="true" />

                  {/* Right fine-grid page: Frosted Vellum Map Pocket + Postmark & Rubber Date Stamp + Handwritten City Journal */}
                  <div className="notebook-page page-right">
                    <div className="notebook-top-collage">
                      {/* Cosmos & Lumière inspired Frosted Vellum Archival Pocket with Semicircular Thumb-Notch */}
                      <div className="vellum-pocket-wrap" title={`${meta.name} 地理档案袋`}>
                        <div className="vellum-pocket-insert">
                          <MiniMapClipping feature={regionFeature} tintColor={record?.tintColor} />
                        </div>
                        <div className="vellum-pocket-sleeve" aria-hidden="true">
                          <svg
                            className="vellum-sleeve-lip"
                            viewBox="0 0 112 16"
                            preserveAspectRatio="none"
                          >
                            <path
                              d="M 0 0 L 40 0 A 16 14 0 0 0 72 0 L 112 0 L 112 16 L 0 16 Z"
                              fill="rgba(249, 245, 236, 0.72)"
                            />
                            <path
                              d="M 0 0.6 L 40 0.6 A 16 14 0 0 0 72 0.6 L 112 0.6"
                              fill="none"
                              stroke="rgba(164, 140, 108, 0.42)"
                              strokeWidth="1"
                            />
                          </svg>
                          <div className="vellum-sleeve-body">
                            <span className="vellum-sleeve-caption">ARCHIVE MAP</span>
                          </div>
                        </div>
                      </div>

                      <div className="notebook-stamp-zone">
                        <div className="perforated-stamp-mount">
                          <VintagePostmark
                            title={meta.shortName}
                            enName={meta.enName}
                            dateStr={activePhoto?.takenAt || record?.firstVisitedAt}
                            size={82}
                          />
                        </div>
                        <div className="rubber-date-stamp" aria-hidden="true">
                          <span className="rubber-stamp-top">EXPEDITION LOG</span>
                          <span className="rubber-stamp-date">
                            {(activePhoto?.takenAt || record?.firstVisitedAt || new Date().toISOString().slice(0, 10))
                              .slice(0, 10)
                              .replace(/-/g, ' · ')}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="nb-epigraph-box">
                      <textarea
                        rows={2}
                        className="nb-signature-input"
                        value={record?.signatureNote || ''}
                        placeholder="写一句短签（悬停地图时展示，自动折行）"
                        onChange={(e) =>
                          updateRegionMeta(regionId, { signatureNote: e.target.value })
                        }
                      />
                    </div>

                    <div className="notebook-journal-section">
                      <div className="nb-section-label">旅途手记 · JOURNAL</div>
                      <textarea
                        className="nb-journal-textarea"
                        value={record?.diaryNote || ''}
                        placeholder={`记录关于${meta.shortName}的风、味道与细节……`}
                        onChange={(e) =>
                          updateRegionMeta(regionId, { diaryNote: e.target.value })
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODE 2: 3D SPATIAL CORRIDOR */}
        {galleryView === 'corridor' && (
          <div className="corridor-stage" onWheel={handleHeroWheel}>
            {regionPhotos.length === 0 ? (
              <div className="empty-frame-invite" onClick={() => fileInputRef.current?.click()}>
                <div className="empty-frame-mat">
                  <h3>3D 记忆回廊静候你的照片</h3>
                  <span className="btn-walnut-primary small">上传照片</span>
                </div>
              </div>
            ) : (
              <div className="corridor-track">
                {regionPhotos.map((p, idx) => {
                  const offset = idx - activeIndex;
                  if (Math.abs(offset) > 2) return null;
                  const isCenter = offset === 0;
                  return (
                    <div
                      key={p.id}
                      className={`corridor-card ${isCenter ? 'is-center' : ''}`}
                      style={{
                        transform: `translateX(${offset * 340}px) translateZ(${
                          isCenter ? 0 : -190 - Math.abs(offset) * 70
                        }px) rotateY(${offset * -24}deg) scale(${isCenter ? 1 : 0.84})`,
                        opacity: isCenter ? 1 : 0.62 - Math.abs(offset) * 0.14,
                        zIndex: 10 - Math.abs(offset),
                      }}
                      onClick={() => !isCenter && setActivePhotoId(p.id)}
                    >
                      <PhotoFrame
                        photo={p}
                        meta={meta}
                        isCover={record?.coverPhotoId === p.id}
                        flipped={isCenter && flipped}
                        onToggleFlip={() => isCenter && setFlipped((f) => !f)}
                        onUpdate={(patch) => updatePhoto(p.id, patch)}
                        onSetCover={() => updateRegionMeta(regionId, { coverPhotoId: p.id })}
                        onDelete={() => deletePhoto(p.id)}
                        compact={!isCenter}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* MODE 3: FOCUS LOUPE LIGHTBOX */}
        {galleryView === 'loupe' && (
          <div className="loupe-stage">
            {activePhoto ? (
              <>
                <div
                  className="loupe-canvas-wrap"
                  style={{ transform: `scale(${loupeZoom})` }}
                  onWheel={(e) => {
                    e.preventDefault();
                    setLoupeZoom((z) => Math.max(0.85, Math.min(2.2, z - e.deltaY * 0.001)));
                  }}
                >
                  <PhotoFrame
                    photo={activePhoto}
                    meta={meta}
                    isCover={record?.coverPhotoId === activePhoto.id}
                    flipped={flipped}
                    onToggleFlip={() => setFlipped((f) => !f)}
                    onUpdate={(patch) => updatePhoto(activePhoto.id, patch)}
                    onSetCover={() => updateRegionMeta(regionId, { coverPhotoId: activePhoto.id })}
                    onDelete={() => deletePhoto(activePhoto.id)}
                  />
                </div>
                <div className="loupe-toolbar">
                  <span className="loupe-zoom-label">缩放 {Math.round(loupeZoom * 100)}%</span>
                  <input
                    type="range"
                    min="0.85"
                    max="2.2"
                    step="0.05"
                    value={loupeZoom}
                    className="brass-timeline-range loupe-brass-range"
                    onChange={(e) => setLoupeZoom(Number(e.target.value))}
                    aria-label="调节灯箱缩放比例"
                  />
                  <button
                    type="button"
                    className="btn-paper-ghost small"
                    onClick={() => setLoupeZoom(1)}
                    disabled={Math.abs(loupeZoom - 1) < 0.01}
                  >
                    <span>100%</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="empty-frame-invite" onClick={() => fileInputRef.current?.click()}>
                <div className="empty-frame-mat">
                  <h3>暂无照片可供精赏</h3>
                  <span className="btn-walnut-primary small">选择照片</span>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* BOTTOM FLOATING OAK-GLASS DOCK: 6 Frame Swatches + Flip Backside + Postcard Export */}
      {activePhoto && (
        <footer className="room-bottom-dock">
          <div className="wood-glass-pill dock-pill">
            <div className="frame-swatch-list">
              {FRAME_STYLES.map((fs) => (
                <button
                  key={fs.id}
                  type="button"
                  className={`frame-swatch-btn ${activePhoto.frameStyle === fs.id ? 'active' : ''}`}
                  onClick={() => {
                    foley.playBrassClick();
                    updatePhoto(activePhoto.id, { frameStyle: fs.id as FrameStyle });
                  }}
                  onDoubleClick={() => {
                    applyFrameStyleToRegion(regionId, fs.id);
                    showToast(`已将「${fs.name}」应用于本站全部照片`, 'warm');
                  }}
                  title={`${fs.subtitle}（双击应用到本站全部）`}
                >
                  <span className={`swatch-mini-icon icon-${fs.id}`} />
                  <span className="swatch-label">{fs.name}</span>
                </button>
              ))}
            </div>

            <span className="pill-divider" />

            <button
              type="button"
              className={`dock-flip-btn ${flipped ? 'active' : ''}`}
              onClick={() => {
                foley.playPageFlip();
                setFlipped((v) => !v);
              }}
            >
              <RotateCw size={13} />
              <span>{flipped ? '翻回相框正面 (F)' : '翻转背面日记 (F)'}</span>
            </button>

            <button
              type="button"
              className="dock-export-btn"
              onClick={handleExportPostcard}
              title="将当前装裱照片导出为高清明信片 PNG"
            >
              <Download size={14} />
            </button>
          </div>
        </footer>
      )}
    </section>
  );
};
