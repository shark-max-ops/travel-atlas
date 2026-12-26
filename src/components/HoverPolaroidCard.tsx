import React from 'react';
import type { MemoryPhoto, RegionProperties, RegionRecord, RegionStatus } from '../types/atlas';
import { useBlobUrl } from '../hooks/useBlobUrl';

interface HoverPolaroidCardProps {
  meta: RegionProperties;
  record?: RegionRecord | null;
  coverPhoto: MemoryPhoto | null;
  photoCount: number;
  chinaLitCount?: number;
  bulkPaintMode: boolean;
  bulkPaintStatus: RegionStatus;
  screenPos: { x: number; y: number };
}

/**
 * Tactile map hover preview:
 * - Visited / home regions with memories float a miniature tilted Polaroid print with washi tape.
 * - Unvisited or empty regions keep the restrained cotton-paper archival tag.
 */
export const HoverPolaroidCard: React.FC<HoverPolaroidCardProps> = ({
  meta,
  record,
  coverPhoto,
  photoCount,
  chinaLitCount = 0,
  bulkPaintMode,
  bulkPaintStatus,
  screenPos,
}) => {
  const thumbUrl = useBlobUrl(coverPhoto?.thumbKey);

  const isChinaWorld = meta.id === 'WORLD:CN';
  const isLit =
    (isChinaWorld && chinaLitCount > 0) ||
    record?.status === 'visited' ||
    record?.status === 'home';
  const showPolaroid = !bulkPaintMode && isLit && Boolean(coverPhoto);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 760;

  if (showPolaroid && coverPhoto) {
    const cardW = 198;
    const cardH = 224;
    const placeRight = screenPos.x + 22 + cardW < vw - 16;
    const left = placeRight
      ? Math.max(16, screenPos.x + 20)
      : Math.max(16, screenPos.x - cardW - 20);
    const top = Math.min(vh - cardH - 20, Math.max(76, screenPos.y - cardH * 0.48));

    // Gentle parallax tilt linked subtly to horizontal screen position
    const tiltDeg = ((screenPos.x / Math.max(1, vw)) - 0.5) * 4.5 - 1.8;
    const dateLabel = (record?.firstVisitedAt || coverPhoto.takenAt || '')
      .slice(0, 7)
      .replace('-', ' · ');

    return (
      <div
        className="hover-polaroid-card"
        style={{
          left,
          top,
          transform: `rotate(${tiltDeg.toFixed(2)}deg)`,
        }}
        aria-hidden="true"
      >
        <div
          className={`washi-strip washi-${coverPhoto.washiStyle || 'sage'} hover-polaroid-tape`}
        />
        <div className="hover-polaroid-frame">
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={meta.shortName}
              className="hover-polaroid-img"
              draggable={false}
            />
          ) : (
            <div className="hover-polaroid-skeleton" />
          )}
          <span className="hover-polaroid-count">
            {isChinaWorld ? `${chinaLitCount} 城 · ${photoCount} 图` : `${photoCount} 图`}
          </span>
        </div>

        <div className="hover-polaroid-caption">
          <div className="hover-polaroid-head">
            <span className="hover-polaroid-name">
              {meta.scope === 'china' ? meta.shortName : meta.name}
            </span>
            {dateLabel && <span className="hover-polaroid-date">{dateLabel}</span>}
          </div>
          {record?.signatureNote ? (
            <div className="hover-polaroid-quote">“{record.signatureNote}”</div>
          ) : (
            <div className="hover-polaroid-hint">
              {isChinaWorld
                ? '双击展开中国 370 城详图'
                : meta.scope === 'china'
                ? `${meta.province} · 双击步入记忆手账`
                : `${meta.enName || meta.continent} · 点击查看手账`}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Fallback: Whisper-quiet cotton-paper archival tag for unexplored / empty regions
  const left = Math.min(vw - 220, Math.max(16, screenPos.x + 18));
  const top = Math.min(vh - 100, Math.max(82, screenPos.y - 24));

  return (
    <div className="hover-paper-tag" style={{ left, top }} aria-hidden="true">
      <div className="hover-paper-title">
        <span>{meta.scope === 'china' ? meta.shortName : meta.name}</span>
        <span className="hover-paper-en">
          {meta.scope === 'china' ? meta.province : meta.enName}
        </span>
      </div>
      <div className="hover-paper-sub">
        {isChinaWorld ? (
          <span>已点亮 {chinaLitCount} 座城 · 双击展开中国详图</span>
        ) : bulkPaintMode ? (
          <span>点击切换「{bulkPaintStatus === 'visited' ? '已点亮' : '状态'}」</span>
        ) : isLit ? (
          <span>
            {record?.firstVisitedAt?.slice(0, 7) || '已点亮'} · {photoCount} 张回忆
            {meta.scope === 'china' ? ' · 双击穿越' : ''}
          </span>
        ) : (
          <span>
            {meta.scope === 'china' ? `${meta.name} · 点击标记或点亮` : `${meta.continent} · 点击查看或点亮`}
          </span>
        )}
      </div>
    </div>
  );
};
