import * as d3Geo from 'd3-geo';
import type { RegionRecord } from '../types/atlas';
import { pickRegionWatercolor } from '../types/atlas';
import type { LoadedGeoData, RegionFeature } from './geoLoader';
import { buildChinaReliefCanvas } from './terrainRelief';

export interface ChinaMapStateInput {
  regions: Record<string, RegionRecord>;
  hoveredId: string | null;
  selectedId: string | null;
  showFlightArcs: boolean;
  showLabels: boolean;
  replayYearLimit: number | null;
}

export interface ChinaMapCallbacks {
  onHover: (regionId: string | null, screenPos: { x: number; y: number } | null) => void;
  onClick: (regionId: string | null, screenPos: { x: number; y: number } | null) => void;
  onDoubleClickCity: (regionId: string, screenPos: { x: number; y: number }) => void;
}

interface CachedCity {
  feature: RegionFeature;
  index: number; // 1-based for color picking
  path: Path2D;
  screenCenter: [number, number];
}

interface RippleFx {
  x: number;
  y: number;
  color: string;
  startAt: number;
}

function yearOf(dateStr?: string): number {
  if (!dateStr) return 0;
  const y = Number(dateStr.slice(0, 4));
  return Number.isFinite(y) ? y : 0;
}

export class ChinaMap2D {
  private container: HTMLElement;
  private geo: LoadedGeoData;
  private callbacks: ChinaMapCallbacks;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private pickCanvas: HTMLCanvasElement;
  private pickCtx: CanvasRenderingContext2D;
  private paperPattern: CanvasPattern | null = null;
  private reliefCanvas: HTMLCanvasElement | null = null;

  private width = 960;
  private height = 640;
  private dpr = 1;

  private mainProj!: d3Geo.GeoProjection;
  private insetProj!: d3Geo.GeoProjection;
  private insetBox = { x: 0, y: 0, w: 112, h: 146 };

  private cachedCities: CachedCity[] = [];
  private cachedCityById = new Map<string, CachedCity>();
  private cachedProvinces: Path2D[] = [];
  private cachedInsetCities: Array<{ id: string; index: number; path: Path2D }> = [];
  private cachedInsetTenDash: Path2D[] = [];

  // Pan & Zoom camera transform (in CSS pixels)
  private tx = 0;
  private ty = 0;
  private scale = 1;
  private targetTx = 0;
  private targetTy = 0;
  private targetScale = 1;
  private vx = 0;
  private vy = 0;

  private dragging = false;
  private dragMoved = false;
  private downX = 0;
  private downY = 0;
  private lastX = 0;
  private lastY = 0;
  private lastHoveredId: string | null = null;
  private pickDirty = true;
  private renderDirty = true;

  private ripples: RippleFx[] = [];
  private prevLitSet = new Set<string>();

  private state: ChinaMapStateInput = {
    regions: {},
    hoveredId: null,
    selectedId: null,
    showFlightArcs: true,
    showLabels: true,
    replayYearLimit: null,
  };

  private rafId = 0;
  private paused = false;
  private destroyed = false;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, geo: LoadedGeoData, callbacks: ChinaMapCallbacks) {
    this.container = container;
    this.geo = geo;
    this.callbacks = callbacks;

    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.cursor = 'grab';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;

    this.pickCanvas = document.createElement('canvas');
    this.pickCtx = this.pickCanvas.getContext('2d', { willReadFrequently: true })!;
    this.paperPattern = this.createPaperPattern();

    this.handleResize();
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.animate();
  }

  private createPaperPattern(): CanvasPattern | null {
    const p = document.createElement('canvas');
    p.width = 72;
    p.height = 72;
    const pctx = p.getContext('2d')!;
    for (let i = 0; i < 240; i++) {
      const x = Math.random() * 72;
      const y = Math.random() * 72;
      pctx.fillStyle = i % 2 === 0 ? 'rgba(135, 115, 92, 0.045)' : 'rgba(255, 252, 245, 0.075)';
      pctx.fillRect(x, y, 1.3, 1.3);
    }
    return this.ctx.createPattern(p, 'repeat');
  }

  private handleResize(): void {
    if (this.destroyed) return;
    this.width = Math.max(this.container.clientWidth, 400);
    this.height = Math.max(this.container.clientHeight, 360);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);

    this.pickCanvas.width = this.width;
    this.pickCanvas.height = this.height;

    this.rebuildProjections();
    this.pickDirty = true;
    this.renderDirty = true;
  }

  private rebuildProjections(): void {
    const padX = Math.max(48, this.width * 0.075);
    const padTop = 76;
    const padBottom = 86;

    // Fit mainland China + Taiwan + Hainan cleanly (exclude distant Sansha reefs from main bounding fit)
    const mainFeatures = this.geo.chinaProvinces.filter((f) => f.properties.adcode !== '100000_JD');
    const mainFc = {
      type: 'FeatureCollection' as const,
      features: mainFeatures,
    };

    this.mainProj = d3Geo
      .geoConicEqualArea()
      .parallels([25, 47])
      .rotate([-105, 0])
      .fitExtent(
        [
          [padX, padTop],
          [this.width - padX - 40, this.height - padBottom],
        ],
        mainFc
      );

    // Inset box for South China Sea (bottom-right)
    const iw = Math.min(118, Math.max(92, this.width * 0.095));
    const ih = Math.round(iw * 1.3);
    this.insetBox = {
      x: this.width - iw - Math.max(24, this.width * 0.045),
      y: this.height - ih - 86,
      w: iw,
      h: ih,
    };

    const insetBoundsFeature = {
      type: 'Feature' as const,
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [106.5, 3.0],
          [122.5, 24.5],
        ],
      },
      properties: {},
    };
    this.insetProj = d3Geo.geoMercator().fitExtent(
      [
        [this.insetBox.x + 6, this.insetBox.y + 6],
        [this.insetBox.x + this.insetBox.w - 6, this.insetBox.y + this.insetBox.h - 20],
      ],
      insetBoundsFeature
    );

    const pathGen = d3Geo.geoPath(this.mainProj);
    const insetPathGen = d3Geo.geoPath(this.insetProj);

    this.cachedCities = [];
    this.cachedCityById.clear();
    this.cachedInsetCities = [];

    for (let i = 0; i < this.geo.chinaCities.length; i++) {
      const f = this.geo.chinaCities[i];
      const d = pathGen(f) || '';
      const p2d = new Path2D(d);
      const projectedCenter = this.mainProj(f.properties.center) || [this.width / 2, this.height / 2];
      const item: CachedCity = {
        feature: f,
        index: i + 1,
        path: p2d,
        screenCenter: [projectedCenter[0], projectedCenter[1]],
      };
      this.cachedCities.push(item);
      this.cachedCityById.set(f.properties.id, item);

      // Include Hainan, Guangdong, Taiwan, Sansha in the South China Sea inset
      const pCode = f.properties.provinceCode;
      if (pCode === '460000' || pCode === '440000' || pCode === '710000' || pCode === '810000' || pCode === '820000') {
        const idStr = insetPathGen(f);
        if (idStr) {
          this.cachedInsetCities.push({
            id: f.properties.id,
            index: i + 1,
            path: new Path2D(idStr),
          });
        }
      }
    }

    this.cachedProvinces = this.geo.chinaProvinces.map((f) => new Path2D(pathGen(f) || ''));
    this.cachedInsetTenDash = this.geo.chinaTenDash.map((f) => new Path2D(insetPathGen(f) || ''));
    this.reliefCanvas = buildChinaReliefCanvas(
      this.width,
      this.height,
      this.mainProj,
      this.geo.chinaProvinces
    );
  }

  private renderPickingBuffer(): void {
    const pctx = this.pickCtx;
    pctx.clearRect(0, 0, this.width, this.height);
    pctx.imageSmoothingEnabled = false;

    pctx.save();
    pctx.translate(this.tx, this.ty);
    pctx.scale(this.scale, this.scale);
    for (const c of this.cachedCities) {
      const r = (c.index >> 16) & 255;
      const g = (c.index >> 8) & 255;
      const b = c.index & 255;
      pctx.fillStyle = `rgb(${r},${g},${b})`;
      pctx.fill(c.path);
    }
    // Enlarged clickable hit halo for tiny regions (HK, Macao, Xiamen, Shenzhen, etc.)
    for (const c of this.cachedCities) {
      if (!c.feature.properties.tiny) continue;
      const r = (c.index >> 16) & 255;
      const g = (c.index >> 8) & 255;
      const b = c.index & 255;
      pctx.fillStyle = `rgb(${r},${g},${b})`;
      pctx.beginPath();
      pctx.arc(c.screenCenter[0], c.screenCenter[1], 11 / this.scale, 0, Math.PI * 2);
      pctx.fill();
    }
    pctx.restore();

    // Inset picking area (clipped to insetBox)
    const { x, y, w, h } = this.insetBox;
    pctx.save();
    pctx.beginPath();
    pctx.rect(x, y, w, h);
    pctx.clip();
    pctx.fillStyle = 'rgb(0,0,0)';
    pctx.fillRect(x, y, w, h);
    for (const ic of this.cachedInsetCities) {
      const r = (ic.index >> 16) & 255;
      const g = (ic.index >> 8) & 255;
      const b = ic.index & 255;
      pctx.fillStyle = `rgb(${r},${g},${b})`;
      pctx.fill(ic.path);
    }
    // Also make Sansha clickable comfortably in the lower inset
    const sansha = this.cachedCityById.get('CN:460300');
    if (sansha) {
      const r = (sansha.index >> 16) & 255;
      const g = (sansha.index >> 8) & 255;
      const b = sansha.index & 255;
      pctx.fillStyle = `rgb(${r},${g},${b})`;
      pctx.fillRect(x + 20, y + h * 0.44, w - 34, h * 0.42);
    }
    pctx.restore();

    this.pickDirty = false;
  }

  private pickAtClient(clientX: number, clientY: number): {
    regionId: string | null;
    screenPos: { x: number; y: number };
  } {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.round(clientX - rect.left);
    const y = Math.round(clientY - rect.top);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) {
      return { regionId: null, screenPos: { x, y } };
    }
    if (this.pickDirty) this.renderPickingBuffer();
    const px = this.pickCtx.getImageData(x, y, 1, 1).data;
    if (px[3] < 250) return { regionId: null, screenPos: { x, y } };
    const idx = (px[0] << 16) | (px[1] << 8) | px[2];
    if (idx <= 0 || idx > this.cachedCities.length) {
      return { regionId: null, screenPos: { x, y } };
    }
    return {
      regionId: this.cachedCities[idx - 1].feature.properties.id,
      screenPos: { x, y },
    };
  }

  public updateState(next: ChinaMapStateInput): void {
    // Detect newly illuminated cities to spawn watercolor bloom ripple
    const now = performance.now();
    const nextLit = new Set<string>();
    for (const [id, rec] of Object.entries(next.regions)) {
      if (rec.scope === 'china' && (rec.status === 'visited' || rec.status === 'home')) {
        nextLit.add(id);
        if (this.prevLitSet.size > 0 && !this.prevLitSet.has(id)) {
          const cached = this.cachedCityById.get(id);
          if (cached) {
            this.ripples.push({
              x: cached.screenCenter[0],
              y: cached.screenCenter[1],
              color: rec.tintColor || pickRegionWatercolor(id),
              startAt: now,
            });
          }
        }
      }
    }
    this.prevLitSet = nextLit;
    this.state = next;
    this.renderDirty = true;
  }

  public focusCity(regionId: string, zoomScale = 2.5): { x: number; y: number } | null {
    const cached = this.cachedCityById.get(regionId);
    if (!cached) return null;
    const [cx, cy] = cached.screenCenter;
    this.targetScale = Math.max(1.2, Math.min(5.2, zoomScale));
    this.targetTx = this.width * 0.5 - cx * this.targetScale;
    this.targetTy = this.height * 0.5 - cy * this.targetScale;
    this.vx = 0;
    this.vy = 0;
    this.renderDirty = true;
    return { x: this.width * 0.5, y: this.height * 0.5 };
  }

  public resetView(): void {
    this.targetScale = 1;
    this.targetTx = 0;
    this.targetTy = 0;
    this.vx = 0;
    this.vy = 0;
    this.renderDirty = true;
  }

  public getCityScreenPosition(regionId: string): { x: number; y: number } | null {
    const cached = this.cachedCityById.get(regionId);
    if (!cached) return null;
    return {
      x: cached.screenCenter[0] * this.scale + this.tx,
      y: cached.screenCenter[1] * this.scale + this.ty,
    };
  }

  private bindEvents(): void {
    const el = this.canvas;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.dragMoved = false;
      this.downX = e.clientX;
      this.downY = e.clientY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.vx = 0;
      this.vy = 0;
      el.style.cursor = 'grabbing';
      el.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (this.dragging) {
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > 5) {
          this.dragMoved = true;
        }
        this.tx += dx;
        this.ty += dy;
        this.targetTx = this.tx;
        this.targetTy = this.ty;
        this.vx = dx;
        this.vy = dy;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.pickDirty = true;
        this.renderDirty = true;
        return;
      }

      const picked = this.pickAtClient(e.clientX, e.clientY);
      el.style.cursor = picked.regionId ? 'pointer' : 'grab';
      if (picked.regionId !== this.lastHoveredId) {
        this.lastHoveredId = picked.regionId;
        this.callbacks.onHover(picked.regionId, picked.regionId ? picked.screenPos : null);
      } else if (picked.regionId) {
        this.callbacks.onHover(picked.regionId, picked.screenPos);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      el.style.cursor = 'grab';
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (!this.dragMoved) {
        const picked = this.pickAtClient(e.clientX, e.clientY);
        this.callbacks.onClick(picked.regionId, picked.regionId ? picked.screenPos : null);
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      const picked = this.pickAtClient(e.clientX, e.clientY);
      if (picked.regionId) {
        this.callbacks.onDoubleClickCity(picked.regionId, picked.screenPos);
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.0014);
      const nextScale = Math.max(0.82, Math.min(7.5, this.targetScale * factor));
      const worldX = (mx - this.targetTx) / this.targetScale;
      const worldY = (my - this.targetTy) / this.targetScale;
      this.targetScale = nextScale;
      this.targetTx = mx - worldX * nextScale;
      this.targetTy = my - worldY * nextScale;
      this.vx = 0;
      this.vy = 0;
      this.renderDirty = true;
    };

    const onPointerLeave = () => {
      if (!this.dragging && this.lastHoveredId) {
        this.lastHoveredId = null;
        this.callbacks.onHover(null, null);
      }
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('pointerleave', onPointerLeave);
    el.addEventListener('dblclick', onDoubleClick);
    el.addEventListener('wheel', onWheel, { passive: false });

    (this as unknown as { _cleanup: () => void })._cleanup = () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('dblclick', onDoubleClick);
      el.removeEventListener('wheel', onWheel);
    };
  }

  private isWithinYear(rec?: RegionRecord): boolean {
    if (!rec) return false;
    if (this.state.replayYearLimit === null) return true;
    const y = yearOf(rec.firstVisitedAt);
    return y === 0 || y <= this.state.replayYearLimit;
  }

  private drawFrame(now: number): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const { regions, hoveredId, selectedId, showFlightArcs, showLabels } = this.state;

    ctx.save();
    ctx.translate(this.tx, this.ty);
    ctx.scale(this.scale, this.scale);

    // 1. Engraved coastal water-lining & multi-layer embossed paper-cutout drop shadow on sunlit oak desk
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(148, 124, 94, 0.09)';
    ctx.lineWidth = 14 / this.scale;
    for (const pPath of this.cachedProvinces) ctx.stroke(pPath);
    ctx.strokeStyle = 'rgba(136, 112, 82, 0.14)';
    ctx.lineWidth = 6 / this.scale;
    for (const pPath of this.cachedProvinces) ctx.stroke(pPath);
    ctx.restore();

    // 3-tier grounded studio shadow (top-left sunlight casting soft shadow to bottom-right)
    const shadowTiers: Array<{ dx: number; dy: number; fill: string }> = [
      { dx: 3.4, dy: 8.2, fill: 'rgba(68, 50, 32, 0.055)' },
      { dx: 1.8, dy: 4.8, fill: 'rgba(68, 50, 32, 0.09)' },
      { dx: 0.7, dy: 2.1, fill: 'rgba(62, 45, 28, 0.12)' },
    ];
    for (const tier of shadowTiers) {
      ctx.save();
      ctx.translate(tier.dx / this.scale, tier.dy / this.scale);
      ctx.fillStyle = tier.fill;
      for (const pPath of this.cachedProvinces) ctx.fill(pPath);
      ctx.restore();
    }

    // Subtle sunlit top-left deckle paper bevel catchlight
    ctx.save();
    ctx.translate(-0.85 / this.scale, -0.85 / this.scale);
    ctx.fillStyle = 'rgba(255, 252, 245, 0.65)';
    for (const pPath of this.cachedProvinces) ctx.fill(pPath);
    ctx.restore();

    // 2. City polygons (unexplored cream cotton-paper vs layered botanical watercolor wash)
    const litChrono: Array<{ city: CachedCity; rec: RegionRecord }> = [];
    const wishCities: CachedCity[] = [];
    let hoveredCityObj: CachedCity | null = null;
    let selectedCityObj: CachedCity | null = null;

    for (const c of this.cachedCities) {
      const id = c.feature.properties.id;
      const rec = regions[id];
      const activeRec = this.isWithinYear(rec) ? rec : undefined;
      const isLit = activeRec && (activeRec.status === 'visited' || activeRec.status === 'home');
      const isWish = activeRec?.status === 'wishlist';
      const isTransit = activeRec?.status === 'transit';
      const isHover = id === hoveredId;
      const isSel = id === selectedId;
      if (isHover) hoveredCityObj = c;
      if (isSel) selectedCityObj = c;

      if (isLit && activeRec) {
        const tint = activeRec.tintColor || pickRegionWatercolor(id);
        ctx.save();
        ctx.fillStyle = '#F6F1E6';
        ctx.fill(c.path);
        ctx.fillStyle = tint;
        ctx.globalAlpha = isHover || isSel ? 0.64 : activeRec.status === 'home' ? 0.56 : 0.46;
        ctx.fill(c.path);
        // Inner watercolor pigment pooling rim
        ctx.strokeStyle = tint;
        ctx.globalAlpha = 0.78;
        ctx.lineWidth = 1.45 / this.scale;
        ctx.stroke(c.path);
        ctx.restore();
        litChrono.push({ city: c, rec: activeRec });
      } else if (isWish) {
        ctx.fillStyle = isHover ? '#EAE0CB' : '#EFE7D6';
        ctx.fill(c.path);
        wishCities.push(c);
      } else if (isTransit) {
        ctx.fillStyle = isHover ? '#E1E2DC' : '#EAEAE2';
        ctx.fill(c.path);
      } else {
        ctx.fillStyle = isHover || isSel ? '#EFE7D8' : '#F6F1E6';
        ctx.fill(c.path);
      }

      // Fine sepia city boundary
      ctx.strokeStyle =
        isSel
          ? '#8E6232'
          : isHover
          ? 'rgba(138, 102, 58, 0.76)'
          : 'rgba(148, 130, 106, 0.32)';
      ctx.lineWidth = (isSel ? 1.7 : isHover ? 1.2 : 0.58) / this.scale;
      ctx.stroke(c.path);
    }

    // 3. Cached Swiss-style warm topographic shaded relief + cotton-paper fiber weave
    if (this.reliefCanvas) {
      ctx.save();
      ctx.globalAlpha = 0.76;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.reliefCanvas, 0, 0, this.width, this.height);
      ctx.restore();
    }

    if (this.paperPattern) {
      ctx.save();
      ctx.globalAlpha = 0.68;
      ctx.fillStyle = this.paperPattern;
      for (const pPath of this.cachedProvinces) {
        ctx.fill(pPath);
      }
      ctx.restore();
    }

    // 4. Two-pass engraved provincial outlines (delicate ivory breathing halo + crisp walnut ink)
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.55)';
    ctx.lineWidth = 2.15 / this.scale;
    for (const pPath of this.cachedProvinces) {
      ctx.stroke(pPath);
    }
    ctx.strokeStyle = 'rgba(98, 76, 54, 0.72)';
    ctx.lineWidth = 1.18 / this.scale;
    for (const pPath of this.cachedProvinces) {
      ctx.stroke(pPath);
    }
    ctx.restore();

    // Crisp elevated double-stroke highlight on hovered / selected city
    for (const target of [hoveredCityObj, selectedCityObj]) {
      if (!target) continue;
      const isSel = target === selectedCityObj;
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.85)';
      ctx.lineWidth = (isSel ? 3.2 : 2.5) / this.scale;
      ctx.stroke(target.path);
      ctx.strokeStyle = isSel ? '#8E6232' : 'rgba(154, 113, 58, 0.9)';
      ctx.lineWidth = (isSel ? 1.85 : 1.35) / this.scale;
      ctx.stroke(target.path);
      ctx.restore();
    }

    // 5. Watercolor ink-bloom ripple animation for newly lit cities
    this.ripples = this.ripples.filter((r) => now - r.startAt < 950);
    for (const rp of this.ripples) {
      const t = (now - rp.startAt) / 950;
      const ease = 1 - Math.pow(1 - t, 3);
      const radius = (8 + ease * 54) / this.scale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = rp.color;
      ctx.globalAlpha = (1 - t) * 0.75;
      ctx.lineWidth = (2.6 * (1 - t * 0.6)) / this.scale;
      ctx.stroke();
      ctx.restore();
    }

    // 6. Dashed sepia-ink curved travel routes connecting chronological visited cities
    if (showFlightArcs && litChrono.length >= 2) {
      const sorted = [...litChrono].sort((a, b) =>
        (a.rec.firstVisitedAt || '').localeCompare(b.rec.firstVisitedAt || '')
      );
      ctx.save();
      ctx.strokeStyle = 'rgba(138, 106, 68, 0.56)';
      ctx.lineWidth = 1.15 / this.scale;
      ctx.setLineDash([4.5 / this.scale, 4.5 / this.scale]);
      for (let i = 0; i < sorted.length - 1; i++) {
        const [x1, y1] = sorted[i].city.screenCenter;
        const [x2, y2] = sorted[i + 1].city.screenCenter;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const dist = Math.hypot(dx, dy);
        if (dist < 4) continue;
        const mx = (x1 + x2) / 2 - (dy / dist) * Math.min(48, dist * 0.16);
        const my = (y1 + y2) / 2 + (dx / dist) * Math.min(48, dist * 0.16);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7. Tiny brushed-brass dots for wishlist & tiny territories + tactile brass pushpins on visited cities
    for (const wc of wishCities) {
      const [x, y] = wc.screenCenter;
      ctx.save();
      ctx.strokeStyle = '#B5925B';
      ctx.lineWidth = 1.3 / this.scale;
      ctx.beginPath();
      ctx.arc(x, y, 4.2 / this.scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Pulsing brass selection ring
    if (selectedId) {
      const selCity = this.cachedCityById.get(selectedId);
      if (selCity) {
        const [sx, sy] = selCity.screenCenter;
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.005);
        ctx.save();
        ctx.beginPath();
        ctx.arc(sx, sy, (11 + pulse * 4.5) / this.scale, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(212, 180, 124, 0.24)';
        ctx.fill();
        ctx.strokeStyle = '#B5925B';
        ctx.lineWidth = 1.8 / this.scale;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Tactile brass map pushpins on lit cities
    for (const { city, rec } of litChrono) {
      const [x, y] = city.screenCenter;
      const isHome = rec.status === 'home';
      const r = (isHome ? 5.2 : 4.2) / this.scale;
      ctx.save();
      // Drop shadow on cotton paper
      ctx.fillStyle = 'rgba(54, 42, 30, 0.22)';
      ctx.beginPath();
      ctx.ellipse(x + 1.5 / this.scale, y + 2.2 / this.scale, r * 1.05, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();

      // Double brass compass ring for Home/Lived
      if (isHome) {
        ctx.strokeStyle = '#8C6239';
        ctx.lineWidth = 1.35 / this.scale;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.85, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Metallic brass head gradient
      const grad = ctx.createRadialGradient(
        x - r * 0.35,
        y - r * 0.35,
        r * 0.1,
        x,
        y,
        r
      );
      grad.addColorStop(0, '#F3DFB4');
      grad.addColorStop(0.55, isHome ? '#9C6D42' : '#C59E5E');
      grad.addColorStop(1, '#755632');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8. Clean collision-avoided Chinese city labels on lit cities (or zoomed cities)
    if (showLabels) {
      const occupied: Array<{ x: number; y: number; w: number; h: number }> = [];
      const fontSize = Math.max(10, Math.min(13, 11.5)) / this.scale;
      ctx.font = `500 ${fontSize}px "Noto Serif SC", "Songti SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';

      const drawLabel = (c: CachedCity, emphasis: boolean) => {
        const label = c.feature.properties.shortName;
        const [x, y] = c.screenCenter;
        const ly = y + 7.5 / this.scale;
        const w = label.length * fontSize * 1.15 + 14 / this.scale;
        const h = fontSize * 1.45 + 4 / this.scale;
        const box = { x: x - w / 2, y: ly, w, h };
        const collides = occupied.some(
          (o) =>
            box.x < o.x + o.w &&
            box.x + box.w > o.x &&
            box.y < o.y + o.h &&
            box.y + box.h > o.y
        );
        if (collides) return;
        occupied.push(box);
        ctx.save();
        ctx.lineWidth = 3 / this.scale;
        ctx.strokeStyle = 'rgba(246, 241, 230, 0.9)';
        ctx.strokeText(label, x, ly);
        ctx.fillStyle = emphasis ? '#3A2E22' : '#6A5B4B';
        ctx.fillText(label, x, ly);
        ctx.restore();
      };

      for (const { city } of litChrono) drawLabel(city, true);
      if (this.scale >= 2.25) {
        for (const c of this.cachedCities) {
          if (!regions[c.feature.properties.id]) drawLabel(c, false);
        }
      }
    }

    ctx.restore();

    // 9. Standard South China Sea Inset Frame (南海诸岛小窗)
    this.drawSouthChinaSeaInset(ctx);
  }

  private drawSouthChinaSeaInset(ctx: CanvasRenderingContext2D): void {
    const { x, y, w, h } = this.insetBox;
    const { regions } = this.state;

    ctx.save();
    // Paper card shadow & warm bathymetry wash
    ctx.shadowColor = 'rgba(72, 54, 36, 0.16)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 1.5;
    ctx.shadowOffsetY = 4;
    const insetBg = ctx.createLinearGradient(x, y, x, y + h);
    insetBg.addColorStop(0, '#F7F2E7');
    insetBg.addColorStop(1, '#EFE7D8');
    ctx.fillStyle = insetBg;
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    // Subtle engraved graticule lines inside South China Sea inset
    ctx.strokeStyle = 'rgba(150, 130, 104, 0.18)';
    ctx.lineWidth = 0.6;
    for (let gx = x + w * 0.33; gx < x + w; gx += w * 0.33) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (let gy = y + h * 0.25; gy < y + h; gy += h * 0.25) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }

    // Inset land & islands
    for (const ic of this.cachedInsetCities) {
      const rec = regions[ic.id];
      const isLit = rec && this.isWithinYear(rec) && (rec.status === 'visited' || rec.status === 'home');
      ctx.fillStyle = isLit ? rec.tintColor || '#C97B5D' : '#EAE1D2';
      ctx.globalAlpha = isLit ? 0.55 : 1;
      ctx.fill(ic.path);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(115, 95, 72, 0.58)';
      ctx.lineWidth = 0.72;
      ctx.stroke(ic.path);
    }

    // Official ten-dash line (南海诸岛十段线)
    ctx.strokeStyle = '#7C6348';
    ctx.fillStyle = '#7C6348';
    ctx.lineWidth = 1.25;
    for (const td of this.cachedInsetTenDash) {
      ctx.stroke(td);
    }

    // Tiny decorative island archipelagos + Sansha pin if lit
    const sanshaLit = regions['CN:460300'] && this.isWithinYear(regions['CN:460300']);
    if (sanshaLit) {
      const sp = this.insetProj([112.33, 16.83]);
      if (sp) {
        ctx.fillStyle = '#C59E5E';
        ctx.beginPath();
        ctx.arc(sp[0], sp[1], 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    // Museum atlas double hairline border & caption badge
    ctx.save();
    ctx.strokeStyle = 'rgba(114, 92, 66, 0.68)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.strokeStyle = 'rgba(148, 126, 98, 0.34)';
    ctx.lineWidth = 0.65;
    ctx.strokeRect(x + 3.5, y + 3.5, w - 7, h - 7);

    ctx.fillStyle = 'rgba(246, 241, 230, 0.94)';
    ctx.fillRect(x + w - 55, y + h - 19, 50, 14);
    ctx.font = '500 10px "Noto Serif SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#5F4E3C';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('南海诸岛', x + w - 30, y + h - 11.5);
    ctx.restore();
  }

  private animate = (): void => {
    if (this.destroyed || this.paused) return;
    this.rafId = requestAnimationFrame(this.animate);
    const now = performance.now();

    let moving = this.dragging;
    if (!this.dragging) {
      if (Math.abs(this.vx) > 0.08 || Math.abs(this.vy) > 0.08) {
        this.tx += this.vx;
        this.ty += this.vy;
        this.targetTx = this.tx;
        this.targetTy = this.ty;
        this.vx *= 0.9;
        this.vy *= 0.9;
        this.pickDirty = true;
        moving = true;
      } else {
        const dScale = this.targetScale - this.scale;
        const dTx = this.targetTx - this.tx;
        const dTy = this.targetTy - this.ty;
        if (Math.abs(dScale) > 0.0008 || Math.abs(dTx) > 0.25 || Math.abs(dTy) > 0.25) {
          this.scale += dScale * 0.14;
          this.tx += dTx * 0.14;
          this.ty += dTy * 0.14;
          this.pickDirty = true;
          moving = true;
        }
      }
    }

    if (moving || this.renderDirty || this.ripples.length > 0 || this.state.selectedId) {
      this.renderDirty = false;
      this.drawFrame(now);
    }
  };

  /** Pause 2D Canvas animation loop while transitioning or inside a memory room */
  public setPaused(val: boolean): void {
    if (this.paused === val || this.destroyed) return;
    this.paused = val;
    if (val) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else {
      this.renderDirty = true;
      this.animate();
    }
  }

  public destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    const cleanup = (this as unknown as { _cleanup?: () => void })._cleanup;
    if (cleanup) cleanup();
    if (this.canvas.parentNode === this.container) {
      this.container.removeChild(this.canvas);
    }
  }
}
