import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Compass, Sparkles, X } from 'lucide-react';
import { useAtlasStore, type ScreenRect } from '../store/useAtlasStore';
import { formatCoords } from '../engine/geoLoader';
import { STATUS_META, WATERCOLOR_PALETTE, type RegionStatus } from '../types/atlas';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { getBlobObjectUrl } from '../storage/db';

const ThumbPreview: React.FC<{ blobKey: string }> = ({ blobKey }) => {
  const url = useBlobUrl(blobKey);
  if (!url) return <div className="anchor-thumb-skeleton" />;
  return <img src={url} alt="回忆缩略图" className="anchor-thumb-img" />;
};

export const RegionAnchorCard: React.FC = () => {
  const geo = useAtlasStore((s) => s.geo);
  const selectedRegionId = useAtlasStore((s) => s.selectedRegionId);
  const selectedAnchorPos = useAtlasStore((s) => s.selectedAnchorPos);
  const regions = useAtlasStore((s) => s.regions);
  const photos = useAtlasStore((s) => s.photos);
  const scope = useAtlasStore((s) => s.scope);

  const selectRegion = useAtlasStore((s) => s.selectRegion);
  const setRegionStatus = useAtlasStore((s) => s.setRegionStatus);
  const updateRegionMeta = useAtlasStore((s) => s.updateRegionMeta);
  const enterMemoryRoom = useAtlasStore((s) => s.enterMemoryRoom);
  const setScope = useAtlasStore((s) => s.setScope);

  const firstThumbRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const [predecodedCoverUrl, setPredecodedCoverUrl] = useState<string | null>(null);

  const meta = selectedRegionId && geo ? geo.allById.get(selectedRegionId) : null;
  const record = selectedRegionId ? regions[selectedRegionId] : undefined;

  const regionPhotos = useMemo(() => {
    if (!selectedRegionId) return [];
    return Object.values(photos)
      .filter((p) =>
        selectedRegionId === 'WORLD:CN' ? p.regionId.startsWith('CN:') : p.regionId === selectedRegionId
      )
      .sort((a, b) => a.order - b.order);
  }, [photos, selectedRegionId]);

  // Silently pre-decode the full cover photograph into GPU memory while user views the anchor card
  const coverPhoto = useMemo(() => {
    if (!regionPhotos.length) return null;
    const byCoverId = record?.coverPhotoId
      ? regionPhotos.find((p) => p.id === record.coverPhotoId)
      : undefined;
    return byCoverId || regionPhotos[0];
  }, [regionPhotos, record?.coverPhotoId]);

  useEffect(() => {
    setPredecodedCoverUrl(null);
    if (!coverPhoto) return;
    let alive = true;
    getBlobObjectUrl(coverPhoto.fullKey).then((url) => {
      if (!alive || !url) return;
      setPredecodedCoverUrl(url);
      const img = new Image();
      img.src = url;
      img.decode?.().catch(() => {});
    });
    return () => {
      alive = false;
    };
  }, [coverPhoto]);

  const chinaLitCount = useMemo(() => {
    if (selectedRegionId !== 'WORLD:CN') return 0;
    return Object.values(regions).filter(
      (r) => r.scope === 'china' && (r.status === 'visited' || r.status === 'home')
    ).length;
  }, [regions, selectedRegionId]);

  if (!meta) return null;

  const isChinaOnWorld = meta.id === 'WORLD:CN' && scope === 'world';
  const curStatus: RegionStatus = record?.status || 'unexplored';
  const isLit = curStatus === 'visited' || curStatus === 'home';

  const measureSourceRect = (el?: HTMLElement | null): ScreenRect | undefined => {
    const target = el || firstThumbRef.current || cardRef.current;
    if (!target) return undefined;
    const r = target.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };

  const launchEnter = (clickedEl?: HTMLElement | null) => {
    const thumbImgSrc =
      (clickedEl || firstThumbRef.current)
        ?.querySelector('img')
        ?.getAttribute('src') || null;
    enterMemoryRoom(meta.id, {
      sourceRect: measureSourceRect(clickedEl),
      origin: selectedAnchorPos || undefined,
      coverUrl: predecodedCoverUrl || thumbImgSrc,
    });
  };

  // Smart screen positioning so the washi-taped card hugs the clicked spot without clipping
  const cardW = 296;
  const cardH = isChinaOnWorld ? 278 : 342;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 760;

  let left = vw - cardW - 36;
  let top = Math.max(92, (vh - cardH) / 2);
  if (selectedAnchorPos) {
    const preferRight = selectedAnchorPos.x + 30 + cardW < vw - 24;
    left = preferRight
      ? Math.max(24, selectedAnchorPos.x + 28)
      : Math.max(24, selectedAnchorPos.x - cardW - 28);
    top = Math.min(vh - cardH - 96, Math.max(84, selectedAnchorPos.y - cardH * 0.42));
  }

  const statuses: RegionStatus[] = ['unexplored', 'wishlist', 'transit', 'visited', 'home'];

  return (
    <aside
      ref={cardRef}
      className="anchor-paper-card"
      style={{ left, top }}
      aria-label={`${meta.name} 地区操作卡片`}
    >
      {/* Translucent sage-green washi tape strip holding the paper card */}
      <div className="washi-strip washi-sage-plaid anchor-top-tape" aria-hidden="true" />

      <button
        type="button"
        className="anchor-close-btn"
        onClick={() => selectRegion(null, null)}
        aria-label="关闭卡片"
      >
        <X size={14} />
      </button>

      {/* Miniature photo previews (clicking lifts the photo directly into the wooden frame!) */}
      {regionPhotos.length > 0 && (
        <div className="anchor-thumb-row">
          {regionPhotos.slice(0, 2).map((p, idx) => (
            <button
              key={p.id}
              ref={idx === 0 ? firstThumbRef : undefined}
              type="button"
              className="anchor-thumb-slot"
              onClick={(e) =>
                isChinaOnWorld ? setScope('china') : launchEnter(e.currentTarget)
              }
              title="点击拎起照片进入记忆空间"
            >
              <ThumbPreview blobKey={p.thumbKey} />
            </button>
          ))}
        </div>
      )}

      {/* Title & Coordinates */}
      <div className="anchor-header">
        <div className="anchor-title-line">
          <h3 className="anchor-title">{meta.shortName}</h3>
          {meta.enName && <span className="anchor-en">{meta.enName}</span>}
        </div>
        <div className="anchor-meta-line">
          <span>{meta.scope === 'china' ? `${meta.province} · ${meta.name}` : meta.continent}</span>
          <span className="anchor-coords">{formatCoords(meta.center)}</span>
        </div>
      </div>

      {isChinaOnWorld ? (
        <div className="anchor-china-bridge">
          <p className="anchor-note-text">
            已点亮神州 <strong>{chinaLitCount}</strong> 座城市，珍藏 <strong>{regionPhotos.length}</strong> 张旅途回忆。展开中国详图，逐城点亮你的山河足迹。
          </p>
          <button
            type="button"
            className="btn-walnut-primary anchor-main-cta"
            onClick={() => setScope('china')}
          >
            <Compass size={15} />
            <span>展开中国 370 城详图</span>
            <ArrowRight size={15} />
          </button>
        </div>
      ) : (
        <>
          {/* Compact 5-state pill bar */}
          <div className="anchor-status-group">
            <span className="anchor-micro-label">足迹状态</span>
            <div className="anchor-status-pills">
              {statuses.map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`status-chip ${curStatus === st ? 'active' : ''}`}
                  onClick={() => setRegionStatus(meta.id, st)}
                  title={STATUS_META[st].description}
                >
                  {STATUS_META[st].shortLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Watercolor wash tone picker when illuminated */}
          {isLit && (
            <div className="anchor-watercolor-row">
              <span className="anchor-micro-label">水彩落色</span>
              <div className="watercolor-dots">
                {WATERCOLOR_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`watercolor-dot ${record?.tintColor === hex ? 'active' : ''}`}
                    style={{ backgroundColor: hex }}
                    onClick={() => updateRegionMeta(meta.id, { tintColor: hex })}
                    aria-label={`选择水彩色 ${hex}`}
                  />
                ))}
              </div>
            </div>
          )}

          {record?.signatureNote && (
            <p className="anchor-signature">“{record.signatureNote}”</p>
          )}

          {/* Primary action button */}
          <div className="anchor-actions">
            {isLit ? (
              <button
                type="button"
                className="btn-walnut-primary anchor-main-cta"
                onClick={() => launchEnter()}
              >
                <span>进入记忆展厅</span>
                <span className="anchor-cta-count">{regionPhotos.length} 图</span>
                <ArrowRight size={15} />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn-walnut-primary anchor-main-cta"
                  onClick={() => setRegionStatus(meta.id, 'visited')}
                >
                  <Sparkles size={15} />
                  <span>点亮此地</span>
                </button>
                <button
                  type="button"
                  className="btn-paper-ghost anchor-sub-cta"
                  onClick={() => launchEnter()}
                >
                  点亮并直接进入上传回忆 →
                </button>
              </>
            )}
          </div>
        </>
      )}
    </aside>
  );
};
