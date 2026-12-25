import React, { useLayoutEffect, useRef, useState } from 'react';
import { useAtlasStore, type ScreenRect } from '../store/useAtlasStore';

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
}

/**
 * Plan A — Gorogoa-style Shared-Element FLIP Photo Morph.
 * Zero AI clichés (no spinning compasses, no cloud circles, no particles, no buzzwords).
 * Pure GPU transform + opacity flight lifting the user's real photograph smoothly off the map
 * directly into the 45° mitered hardwood picture frame, and tucking it cleanly back on exit.
 */
export const PortalTransition: React.FC = () => {
  const portal = useAtlasStore((s) => s.portal);
  const motionMode = useAtlasStore((s) => s.settings.motionMode);
  const finishPortalEnter = useAtlasStore((s) => s.finishPortalEnter);
  const finishPortalExit = useAtlasStore((s) => s.finishPortalExit);

  const flyerRef = useRef<HTMLDivElement | null>(null);
  const [spec, setSpec] = useState<MorphSpec | null>(null);

  // Synchronously measure target aperture & compute FLIP delta before browser paint
  useLayoutEffect(() => {
    if (portal.phase !== 'entering' && portal.phase !== 'exiting') {
      setSpec(null);
      return;
    }

    const isEnter = portal.phase === 'entering';
    const duration = isEnter
      ? motionMode === 'fast'
        ? 290
        : 480
      : motionMode === 'fast'
      ? 210
      : 340;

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

    const originRect: ScreenRect = portal.sourceRect || {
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
      fromOpacity: isEnter ? 0.96 : 1,
      toOpacity: isEnter ? 1 : 0.06,
      fromRadius: isEnter ? '8px' : '0px',
      toRadius: isEnter ? '0px' : '8px',
      duration,
      easing: isEnter ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'cubic-bezier(0.32, 0, 0.2, 1)',
      isEnter,
    });
  }, [portal.phase, portal.nonce, portal.sourceRect, portal.exitFromRect, motionMode]);

  // Trigger hardware-composited WAAPI animation synchronously right after spec mounts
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
      if (spec.isEnter) finishPortalEnter();
      else finishPortalExit();
    }, spec.duration + 16);

    return () => {
      window.clearTimeout(timer);
      anim.cancel();
    };
  }, [spec, finishPortalEnter, finishPortalExit]);

  if (!spec || (portal.phase !== 'entering' && portal.phase !== 'exiting')) return null;

  return (
    <div className="photo-morph-layer" aria-hidden="true">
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
