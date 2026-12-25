import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { WorldGlobe3D } from '../engine/WorldGlobe3D';
import { useAtlasStore } from '../store/useAtlasStore';

export const WorldGlobeStage: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<WorldGlobe3D | null>(null);
  const [hoverScreen, setHoverScreen] = useState<{ x: number; y: number } | null>(null);

  const geo = useAtlasStore((s) => s.geo);
  const regions = useAtlasStore((s) => s.regions);
  const photos = useAtlasStore((s) => s.photos);
  const hoveredRegionId = useAtlasStore((s) => s.hoveredRegionId);
  const selectedRegionId = useAtlasStore((s) => s.selectedRegionId);
  const bulkPaintMode = useAtlasStore((s) => s.bulkPaintMode);
  const bulkPaintStatus = useAtlasStore((s) => s.bulkPaintStatus);
  const showFlightArcs = useAtlasStore((s) => s.settings.showFlightArcs);
  const replayYearLimit = useAtlasStore((s) => s.replayYearLimit);
  const replayStepRegionId = useAtlasStore((s) => s.replayStepRegionId);
  const focusRequest = useAtlasStore((s) => s.focusRequest);
  const portal = useAtlasStore((s) => s.portal);

  // Mount Three.js 3D Globe once
  useEffect(() => {
    if (!containerRef.current || !geo) return;
    const globe = new WorldGlobe3D(containerRef.current, geo, {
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
          if (id === 'WORLD:CN') {
            st.setScope('china');
            st.showToast('中国请在城市详图中逐城点亮', 'warm');
            return;
          }
          const cur = st.regions[id]?.status;
          const nextStatus = cur === st.bulkPaintStatus ? 'unexplored' : st.bulkPaintStatus;
          st.setRegionStatus(id, nextStatus, { silent: true });
          return;
        }
        // Smoothly gently center clicked country & open paper anchor card
        const meta = st.geo?.allById.get(id);
        if (meta) {
          globe.flyTo(meta.center[0], meta.center[1]);
        }
        st.selectRegion(id, pos);
      },
      onDoubleClickChina: () => {
        useAtlasStore.getState().setScope('china');
      },
    });
    globeRef.current = globe;
    return () => {
      globe.destroy();
      globeRef.current = null;
    };
  }, [geo]);

  // Sync reactive data to 3D Globe
  useEffect(() => {
    globeRef.current?.updateState({
      regions,
      hoveredId: hoveredRegionId,
      selectedId: selectedRegionId,
      showFlightArcs,
      replayYearLimit,
    });
  }, [regions, hoveredRegionId, selectedRegionId, showFlightArcs, replayYearLimit]);

  // Fly camera on Search focus request or Timeline Replay step
  useEffect(() => {
    if (!focusRequest || !geo || !globeRef.current) return;
    const meta = geo.allById.get(focusRequest.regionId);
    if (meta && meta.scope === 'world') {
      globeRef.current.flyTo(meta.center[0], meta.center[1], 3.15);
    }
  }, [focusRequest, geo]);

  useEffect(() => {
    if (!replayStepRegionId || !geo || !globeRef.current) return;
    const meta = geo.allById.get(replayStepRegionId);
    if (meta) {
      globeRef.current.flyTo(meta.center[0], meta.center[1], 3.25);
    }
  }, [replayStepRegionId, geo]);

  // Pause WebGL render loop while transitioning or inside a memory room so 100% GPU budget goes to FLIP morph
  useEffect(() => {
    if (!globeRef.current) return;
    globeRef.current.setPaused(portal.phase !== 'idle');
  }, [portal.phase]);

  // Hover floating tooltip card (paperclipped cotton-paper style)
  const hoverMeta =
    hoveredRegionId && hoveredRegionId !== selectedRegionId && geo
      ? geo.allById.get(hoveredRegionId)
      : null;
  const hoverRecord = hoverMeta ? regions[hoverMeta.id] : null;
  const hoverChinaCount =
    hoverMeta?.id === 'WORLD:CN'
      ? Object.values(regions).filter(
          (r) => r.scope === 'china' && (r.status === 'visited' || r.status === 'home')
        ).length
      : 0;
  const hoverPhotoCount = hoverMeta
    ? Object.values(photos).filter((p) =>
        hoverMeta.id === 'WORLD:CN' ? p.regionId.startsWith('CN:') : p.regionId === hoverMeta.id
      ).length
    : 0;

  return (
    <div className="map-stage-layer">
      {/* Subtle grounded desk shadow directly beneath the 3D globe */}
      <div className="globe-desk-shadow" aria-hidden="true" />
      <div ref={containerRef} className="globe-canvas-host" />

      {/* Subtle view reset control matching China 2D Map */}
      <button
        type="button"
        className="map-reset-chip"
        onClick={() => globeRef.current?.resetView()}
        title="复位地球仪默认视野与缩放"
      >
        <RotateCcw size={13} />
        <span>视角复位</span>
      </button>

      {hoverMeta && hoverScreen && (
        <div
          className="hover-paper-tag"
          style={{
            left: Math.min(window.innerWidth - 220, Math.max(16, hoverScreen.x + 18)),
            top: Math.min(window.innerHeight - 100, Math.max(82, hoverScreen.y - 24)),
          }}
        >
          <div className="hover-paper-title">
            <span>{hoverMeta.name}</span>
            <span className="hover-paper-en">{hoverMeta.enName}</span>
          </div>
          <div className="hover-paper-sub">
            {hoverMeta.id === 'WORLD:CN' ? (
              <span>
                已点亮 {hoverChinaCount} 座城 · 双击展开中国详图
              </span>
            ) : bulkPaintMode ? (
              <span>点击切换「{bulkPaintStatus === 'visited' ? '已点亮' : '状态'}」</span>
            ) : hoverRecord && (hoverRecord.status === 'visited' || hoverRecord.status === 'home') ? (
              <span>
                {hoverRecord.firstVisitedAt?.slice(0, 7) || '已点亮'} · {hoverPhotoCount} 张回忆
              </span>
            ) : (
              <span>{hoverMeta.continent} · 点击查看或点亮</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
