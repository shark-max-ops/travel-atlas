import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAtlasStore, type ScreenRect } from '../store/useAtlasStore';
import { formatCoords } from '../engine/geoLoader';
import { VintagePostmark } from './MiniRegionStamp';

interface MorphSpec {
  key: string;
  rect: ScreenRect;
  fromTransform: string;
  toTransform: string;
  fromOpacity: number;
  toOpacity: number;
  fromRadius: string;
  toRadius: string;
  duration: number;
  easing: string;
  isEnter: boolean;
  fromCurtain: boolean;
}

/**
 * Cinema Chapter Curtain + Shared-Element FLIP Photo Morph.
 * - Standard mode:
 *   Beat 1 ('curtain'): Full-bleed Ken Burns cover photo backdrop, warm amber film light leak,
 *                       editorial serif title, coordinates, epigraph & arrival postmark stamp (~1.38s, click to skip).
 *   Beat 2 ('entering'): Backdrop dissolves while the photograph morphs seamlessly into the 45° mitered wood frame
 *                        as the oak desk and Traveler's Notebook settle into place.
 * - Fast mode: Direct snappy 290ms shared-element photo morph from map card into frame.
 */
export const PortalTransition: React.FC = () => {
  const portal = useAtlasStore((s) => s.portal);
  const geo = useAtlasStore((s) => s.geo);
  const regions = useAtlasStore((s) => s.regions);
  const photos = useAtlasStore((s) => s.photos);
  const motionMode = useAtlasStore((s) => s.settings.motionMode);
  const finishPortalCurtain = useAtlasStore((s) => s.finishPortalCurtain);
  const finishPortalEnter = useAtlasStore((s) => s.finishPortalEnter);
  const finishPortalExit = useAtlasStore((s) => s.finishPortalExit);

  const flyerRef = useRef<HTMLDivElement | null>(null);
  const cameFromCurtainRef = useRef(false);
  const [spec, setSpec] = useState<MorphSpec | null>(null);
  const [curtainFading, setCurtainFading] = useState(false);

  const meta = portal.regionId && geo ? geo.allById.get(portal.regionId) || null : null;
  const record = portal.regionId ? regions[portal.regionId] : undefined;

  const chapterStats = useMemo(() => {
    if (!portal.regionId || !meta) return { photoCount: 0, orderNum: 1 };
    const photoCount = Object.values(photos).filter((p) => p.regionId === portal.regionId).length;
    const sameScopeLit = Object.values(regions)
      .filter((r) => r.scope === meta.scope && (r.status === 'visited' || r.status === 'home'))
      .sort((a, b) => (a.firstVisitedAt || '').localeCompare(b.firstVisitedAt || ''));
    const idx = sameScopeLit.findIndex((r) => r.regionId === portal.regionId);
    return { photoCount, orderNum: idx >= 0 ? idx + 1 : sameScopeLit.length + 1 };
  }, [portal.regionId, meta, photos, regions]);

  // Beat 1: Cinematic Chapter Curtain timer & click/key skip
  useEffect(() => {
    if (portal.phase !== 'curtain') {
      setCurtainFading(false);
      return;
    }
    cameFromCurtainRef.current = true;
    setCurtainFading(false);

    const fadeTimer = window.setTimeout(() => {
      setCurtainFading(true);
    }, 1440);

    const doneTimer = window.setTimeout(() => {
      finishPortalCurtain();
    }, 1700);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        window.clearTimeout(fadeTimer);
        window.clearTimeout(doneTimer);
        finishPortalCurtain();
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [portal.phase, portal.nonce, finishPortalCurtain]);

  // Beat 2 (Entering) & Exit: Measure hero frame aperture & compute GPU FLIP morph
  useLayoutEffect(() => {
    if (portal.phase !== 'entering' && portal.phase !== 'exiting') {
      setSpec(null);
      if (portal.phase === 'idle') cameFromCurtainRef.current = false;
      return;
    }

    const isEnter = portal.phase === 'entering';
    const fromCurtain = isEnter && cameFromCurtainRef.current;
    const duration = isEnter
      ? fromCurtain
        ? 520
        : motionMode === 'fast'
        ? 290
        : 480
      : motionMode === 'fast'
      ? 210
      : 330;

    const targetEl = document.querySelector(
      '[data-portal-target="hero-photo"]'
    ) as HTMLElement | null;
    const measured = targetEl?.getBoundingClientRect();

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const fallbackTarget: ScreenRect = {
      left: vw * 0.08,
      top: vh * 0.24,
      width: Math.min(480, vw * 0.38),
      height: Math.min(340, vh * 0.44),
    };

    const destRect: ScreenRect = isEnter
      ? measured && measured.width > 20
        ? {
            left: measured.left,
            top: measured.top,
            width: measured.width,
            height: measured.height,
          }
        : fallbackTarget
      : portal.exitFromRect || fallbackTarget;

    // When morphing out of the cinema curtain, start from a centered widescreen aperture
    // so the photograph appears to condense gracefully from the full-bleed curtain into the wooden frame.
    const curtainOriginRect: ScreenRect = {
      left: vw * 0.14,
      top: vh * 0.14,
      width: vw * 0.72,
      height: vh * 0.72,
    };

    const originRect: ScreenRect = fromCurtain
      ? curtainOriginRect
      : portal.sourceRect || {
          left: vw * 0.5 - 64,
          top: vh * 0.5 - 48,
          width: 128,
          height: 96,
        };

    const srcCx = originRect.left + originRect.width / 2;
    const srcCy = originRect.top + originRect.height / 2;
    const dstCx = destRect.left + destRect.width / 2;
    const dstCy = destRect.top + destRect.height / 2;

    const dx = srcCx - dstCx;
    const dy = srcCy - dstCy;
    const sx = Math.max(0.14, originRect.width / Math.max(1, destRect.width));
    const sy = Math.max(0.14, originRect.height / Math.max(1, destRect.height));

    const startDelta = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
    const restDelta = 'translate3d(0, 0, 0) scale(1, 1)';

    setSpec({
      key: `${portal.nonce}_${portal.phase}`,
      rect: destRect,
      fromTransform: isEnter ? startDelta : restDelta,
      toTransform: isEnter ? restDelta : startDelta,
      fromOpacity: isEnter ? (fromCurtain ? 0.92 : 0.96) : 1,
      toOpacity: isEnter ? 1 : 0.06,
      fromRadius: isEnter ? (fromCurtain ? '10px' : '8px') : '0px',
      toRadius: isEnter ? '0px' : '8px',
      duration,
      easing: isEnter ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'cubic-bezier(0.32, 0, 0.2, 1)',
      isEnter,
      fromCurtain,
    });
  }, [portal.phase, portal.nonce, portal.sourceRect, portal.exitFromRect, motionMode]);

  // Run hardware-composited WAAPI animation for Beat 2 / Exit
  useLayoutEffect(() => {
    if (!spec || !flyerRef.current) return;
    const el = flyerRef.current;

    const anim = el.animate(
      [
        {
          transform: spec.fromTransform,
          opacity: spec.fromOpacity,
          borderRadius: spec.fromRadius,
        },
        {
          transform: spec.toTransform,
          opacity: spec.toOpacity,
          borderRadius: spec.toRadius,
        },
      ],
      {
        duration: spec.duration,
        easing: spec.easing,
        fill: 'forwards',
      }
    );

    const timer = window.setTimeout(() => {
      if (spec.isEnter) {
        cameFromCurtainRef.current = false;
        finishPortalEnter();
      } else {
        finishPortalExit();
      }
    }, spec.duration + 18);

    return () => {
      window.clearTimeout(timer);
      anim.cancel();
    };
  }, [spec, finishPortalEnter, finishPortalExit]);

  // Render Beat 1: Cinematic Chapter Curtain
  if (portal.phase === 'curtain' && meta) {
    const visitDate = (record?.firstVisitedAt || '').slice(0, 7).replace('-', ' · ');
    const regionSub =
      meta.scope === 'china'
        ? `${meta.province || '中国'} · ${meta.enName || meta.name}`
        : `${meta.continent || 'WORLD'} · ${meta.enName || meta.name}`;
    const accentTint = record?.tintColor || '#C97B5D';

    return (
      <div
        key={`curtain_${portal.nonce}`}
        className={`chapter-curtain-layer ${curtainFading ? 'is-fading' : ''}`}
        style={{ '--curtain-accent': accentTint } as React.CSSProperties}
        onClick={() => finishPortalCurtain()}
        role="button"
        tabIndex={0}
        aria-label={`进入 ${meta.shortName} 记忆展厅，点击可跳过序幕`}
      >
        {/* Full-bleed Ken Burns cover photograph or warm archival cotton-paper fallback */}
        <div className="curtain-backdrop-wrap" aria-hidden="true">
          {portal.coverUrl ? (
            <img
              src={portal.coverUrl}
              alt=""
              className="curtain-backdrop-img"
              draggable={false}
            />
          ) : (
            <div className="curtain-backdrop-parchment" />
          )}
          <div className="curtain-vignette" />
          <div className="curtain-light-leak" />
          <div className="curtain-film-grain" />
        </div>

        {/* Fine cinema letterboxing hairline frame */}
        <div className="curtain-editorial-frame" aria-hidden="true">
          <div className="curtain-corner-meta top-left">
            <span>ATLAS EXPEDITION ARCHIVE</span>
            <span className="curtain-meta-sep">·</span>
            <span>CHAPTER {String(chapterStats.orderNum).padStart(2, '0')}</span>
          </div>
          <div className="curtain-corner-meta top-right">
            <span>{formatCoords(meta.center)}</span>
          </div>
        </div>

        {/* Center prestige title plate */}
        <div className="curtain-center-plate">
          <div className="curtain-kicker">{regionSub}</div>
          <div className="curtain-title-mask">
            <h1 className="curtain-title-zh">{meta.shortName}</h1>
          </div>
          <div className="curtain-brass-rule" aria-hidden="true" />

          <div className="curtain-meta-row">
            {visitDate && <span>{visitDate}</span>}
            {visitDate && <span className="curtain-meta-dot">·</span>}
            <span>
              {chapterStats.photoCount > 0
                ? `${chapterStats.photoCount} 帧珍藏影像`
                : '全新旅途手账页'}
            </span>
          </div>

          {record?.signatureNote && (
            <p className="curtain-epigraph">“{record.signatureNote}”</p>
          )}
        </div>

        {/* Arrival Vintage Postmark stamping in with tactile overshoot */}
        <div className="curtain-postmark-stamp" aria-hidden="true">
          <VintagePostmark
            title={meta.shortName}
            enName={meta.enName}
            dateStr={record?.firstVisitedAt}
            size={96}
          />
        </div>

        <div className="curtain-skip-hint">点击任意处跳过序幕</div>
      </div>
    );
  }

  // Render Beat 2 / Exit: Shared-element FLIP photo morph
  if (!spec || (portal.phase !== 'entering' && portal.phase !== 'exiting')) return null;

  return (
    <div className={`photo-morph-layer ${spec.fromCurtain ? 'has-curtain-veil' : ''}`} aria-hidden="true">
      {spec.fromCurtain && <div className="photo-morph-curtain-veil" />}
      <div
        key={spec.key}
        ref={flyerRef}
        className={`photo-morph-flyer ${portal.coverUrl ? 'has-photo' : 'is-paper-card'}`}
        style={{
          left: spec.rect.left,
          top: spec.rect.top,
          width: spec.rect.width,
          height: spec.rect.height,
          transform: spec.fromTransform,
          opacity: spec.fromOpacity,
          borderRadius: spec.fromRadius,
        }}
      >
        {portal.coverUrl ? (
          <img src={portal.coverUrl} alt="" className="photo-morph-img" draggable={false} />
        ) : (
          <div className="photo-morph-blank-paper" />
        )}
      </div>
    </div>
  );
};
