import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { WorldGlobe3D } from '../engine/WorldGlobe3D';
import { useAtlasStore } from '../store/useAtlasStore';
import { HoverPolaroidCard } from './HoverPolaroidCard';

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
  const hoverPhotos = useMemo(() => {
    if (!hoverMeta) return [];
    return Object.values(photos)
      .filter((p) =>
        hoverMeta.id === 'WORLD:CN' ? p.regionId.startsWith('CN:') : p.regionId === hoverMeta.id
      )
      .sort((a, b) => a.order - b.order);
  }, [hoverMeta, photos]);

  const hoverCoverPhoto = useMemo(() => {
    if (!hoverPhotos.length) return null;
    if (hoverRecord?.coverPhotoId) {
      const found = hoverPhotos.find((p) => p.id === hoverRecord.coverPhotoId);
      if (found) return found;
    }
    return hoverPhotos[0];
  }, [hoverPhotos, hoverRecord?.coverPhotoId]);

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
        <HoverPolaroidCard
          meta={hoverMeta}
          record={hoverRecord}
          coverPhoto={hoverCoverPhoto}
          photoCount={hoverPhotos.length}
          chinaLitCount={hoverChinaCount}
          bulkPaintMode={bulkPaintMode}
          bulkPaintStatus={bulkPaintStatus}
          screenPos={hoverScreen}
        />
      )}
    </div>
  );
};
