import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { ChinaMap2D } from '../engine/ChinaMap2D';
import { useAtlasStore } from '../store/useAtlasStore';

export const ChinaMapStage: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<ChinaMap2D | null>(null);
  const [hoverScreen, setHoverScreen] = useState<{ x: number; y: number } | null>(null);

  const geo = useAtlasStore((s) => s.geo);
  const regions = useAtlasStore((s) => s.regions);
  const photos = useAtlasStore((s) => s.photos);
  const hoveredRegionId = useAtlasStore((s) => s.hoveredRegionId);
  const selectedRegionId = useAtlasStore((s) => s.selectedRegionId);
  const bulkPaintMode = useAtlasStore((s) => s.bulkPaintMode);
  const bulkPaintStatus = useAtlasStore((s) => s.bulkPaintStatus);
  const showFlightArcs = useAtlasStore((s) => s.settings.showFlightArcs);
  const showLabels = useAtlasStore((s) => s.settings.showLabelsOnMap);
  const replayYearLimit = useAtlasStore((s) => s.replayYearLimit);
  const replayStepRegionId = useAtlasStore((s) => s.replayStepRegionId);
  const focusRequest = useAtlasStore((s) => s.focusRequest);
  const portal = useAtlasStore((s) => s.portal);

  useEffect(() => {
    if (!containerRef.current || !geo) return;
    const chinaMap = new ChinaMap2D(containerRef.current, geo, {
      onHover: (id, pos) => {
        useAtlasStore.getState().setHoveredRegion(id);
        setHoverScreen(pos);
      },
      onClick: (id, pos) => {
        const st = useAtlasStore.getState();
        if (!id) {
          st.selectRegion(null, null);
          return;
        }
        if (st.bulkPaintMode) {
          const cur = st.regions[id]?.status;
          const nextStatus = cur === st.bulkPaintStatus ? 'unexplored' : st.bulkPaintStatus;
          st.setRegionStatus(id, nextStatus, { silent: true });
          return;
        }
        st.selectRegion(id, pos);
      },
      onDoubleClickCity: (id, pos) => {
        const st = useAtlasStore.getState();
        if (st.bulkPaintMode) return;
        st.enterMemoryRoom(id, { origin: pos });
      },
    });
    mapRef.current = chinaMap;
    return () => {
      chinaMap.destroy();
      mapRef.current = null;
    };
  }, [geo]);

  useEffect(() => {
    mapRef.current?.updateState({
      regions,
      hoveredId: hoveredRegionId,
      selectedId: selectedRegionId,
      showFlightArcs,
      showLabels,
      replayYearLimit,
    });
  }, [regions, hoveredRegionId, selectedRegionId, showFlightArcs, showLabels, replayYearLimit]);

  useEffect(() => {
    if (!focusRequest || !geo || !mapRef.current) return;
    const meta = geo.allById.get(focusRequest.regionId);
    if (meta && meta.scope === 'china') {
      const pos = mapRef.current.focusCity(focusRequest.regionId, 2.35);
      if (pos) {
        useAtlasStore.getState().selectRegion(focusRequest.regionId, pos);
      }
    }
  }, [focusRequest, geo]);

  useEffect(() => {
    if (!replayStepRegionId || !geo || !mapRef.current) return;
    const meta = geo.allById.get(replayStepRegionId);
    if (meta && meta.scope === 'china') {
      mapRef.current.focusCity(replayStepRegionId, 1.65);
    }
  }, [replayStepRegionId, geo]);

  // Pause Canvas loop while transitioning or inside a memory room so 100% frames go to FLIP morph
  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.setPaused(portal.phase !== 'idle');
  }, [portal.phase]);

  const hoverMeta =
    hoveredRegionId && hoveredRegionId !== selectedRegionId && geo
      ? geo.allById.get(hoveredRegionId)
      : null;
  const hoverRecord = hoverMeta ? regions[hoverMeta.id] : null;
  const hoverPhotoCount = hoverMeta
    ? Object.values(photos).filter((p) => p.regionId === hoverMeta.id).length
    : 0;

  return (
    <div className="map-stage-layer china-unfold-enter">
      <div ref={containerRef} className="china-canvas-host" />

      {/* Subtle view reset control */}
      <button
        type="button"
        className="map-reset-chip"
        onClick={() => mapRef.current?.resetView()}
        title="重置中国全图视野"
      >
        <RotateCcw size={13} />
        <span>全图居中</span>
      </button>

      {hoverMeta && hoverScreen && (
        <div
          className="hover-paper-tag"
          style={{
            left: Math.min(window.innerWidth - 220, Math.max(16, hoverScreen.x + 16)),
            top: Math.min(window.innerHeight - 100, Math.max(82, hoverScreen.y - 24)),
          }}
        >
          <div className="hover-paper-title">
            <span>{hoverMeta.shortName}</span>
            <span className="hover-paper-en">{hoverMeta.province}</span>
          </div>
          <div className="hover-paper-sub">
            {bulkPaintMode ? (
              <span>点击快速切换点亮状态</span>
            ) : hoverRecord && (hoverRecord.status === 'visited' || hoverRecord.status === 'home') ? (
              <span>
                {hoverRecord.firstVisitedAt?.slice(0, 7) || '已点亮'} · {hoverPhotoCount} 张回忆 · 双击穿越
              </span>
            ) : (
              <span>{hoverMeta.name} · 点击标记或点亮</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
