import * as THREE from 'three';
import * as d3Geo from 'd3-geo';
import type { RegionRecord } from '../types/atlas';
import { pickRegionWatercolor } from '../types/atlas';
import { findWorldCountryAt, type LoadedGeoData } from './geoLoader';
import { buildWorldReliefMaps, type WorldReliefMaps } from './terrainRelief';

const TEX_W = 4096;
const TEX_H = 2048;
const HOVER_TEX_W = 1024;
const HOVER_TEX_H = 512;

export interface GlobeStateInput {
  regions: Record<string, RegionRecord>;
  hoveredId: string | null;
  selectedId: string | null;
  showFlightArcs: boolean;
  replayYearLimit: number | null;
}

export interface GlobeCallbacks {
  onHover: (regionId: string | null, screenPos: { x: number; y: number } | null) => void;
  onClick: (regionId: string | null, screenPos: { x: number; y: number } | null) => void;
  onDoubleClickChina?: () => void;
}

/** Exact alignment with Three.js SphereGeometry(r, w, h) UV mapping */
export function lonLatToVec3(lon: number, lat: number, radius = 1): THREE.Vector3 {
  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return new THREE.Vector3(
    radius * cosLat * Math.cos(lonRad),
    radius * Math.sin(latRad),
    -radius * cosLat * Math.sin(lonRad)
  );
}

export function vec3ToLonLat(localPoint: THREE.Vector3): [number, number] {
  const p = localPoint.clone().normalize();
  const lat = (Math.asin(Math.max(-1, Math.min(1, p.y))) * 180) / Math.PI;
  const lon = (Math.atan2(-p.z, p.x) * 180) / Math.PI;
  return [lon, lat];
}

function yearOf(dateStr?: string): number {
  if (!dateStr) return 0;
  const y = Number(dateStr.slice(0, 4));
  return Number.isFinite(y) ? y : 0;
}

export class WorldGlobe3D {
  private container: HTMLElement;
  private geo: LoadedGeoData;
  private callbacks: GlobeCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private globeGroup: THREE.Group;
  private sphereMesh: THREE.Mesh;
  private hoverSphereMesh: THREE.Mesh;
  private pinsGroup: THREE.Group;
  private arcsGroup: THREE.Group;
  private litBorderLines: THREE.LineSegments | null = null;
  private hoverOutlineLine: THREE.LineSegments | null = null;
  private sparkMeshes: Array<{ mesh: THREE.Mesh; curve: THREE.QuadraticBezierCurve3; phase: number; speed: number }> = [];

  private texCanvas: HTMLCanvasElement;
  private texCtx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private bumpTexture: THREE.CanvasTexture;
  private roughnessTexture: THREE.CanvasTexture;
  private reliefMaps: WorldReliefMaps;
  private hoverCanvas: HTMLCanvasElement;
  private hoverCtx: CanvasRenderingContext2D;
  private hoverTexture: THREE.CanvasTexture;
  private hoverPath: d3Geo.GeoPath;
  private paperNoisePattern: CanvasPattern | null = null;
  private equirectProj: d3Geo.GeoProjection;
  private equirectPath: d3Geo.GeoPath;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  // Rotation & inertia (yaw = Y rot, pitch = X rot)
  // Start centered nicely over East Asia / Eurasia (China ~ 104°E, 32°N)
  private rotY = 0;
  private rotX = 0;
  private velY = 0;
  private velX = 0;
  private targetRotY: number | null = null;
  private targetRotX: number | null = null;
  private cameraZ = 3.85;
  private targetCameraZ = 3.85;

  private dragging = false;
  private dragMoved = false;
  private downX = 0;
  private downY = 0;
  private lastX = 0;
  private lastY = 0;

  private currentState: GlobeStateInput = {
    regions: {},
    hoveredId: null,
    selectedId: null,
    showFlightArcs: true,
    replayYearLimit: null,
  };
  private lastHoveredId: string | null = null;

  private rafId = 0;
  private paused = false;
  private destroyed = false;
  private resizeObserver: ResizeObserver;
  private clock = new THREE.Clock();

  constructor(container: HTMLElement, geo: LoadedGeoData, callbacks: GlobeCallbacks) {
    this.container = container;
    this.geo = geo;
    this.callbacks = callbacks;

    const w = Math.max(container.clientWidth, 640);
    const h = Math.max(container.clientHeight, 480);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 30);
    this.camera.position.set(0, 0, this.cameraZ);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.cursor = 'grab';
    container.appendChild(this.renderer.domElement);

    // Calibrated 3-point warm sunlight studio rig: preserves bright ivory cotton-paper while sculpting genuine 3D curvature & topographic bump relief
    const ambient = new THREE.AmbientLight(0xfff9ee, 1.38);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xfffdf8, 0xd9c5a5, 0.78);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff6e5, 1.65);
    sun.position.set(-2.8, 2.4, 3.1);
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0xf6e6cc, 0.62);
    rim.position.set(3.2, -1.2, 1.3);
    this.scene.add(rim);

    // Offline procedural topographic relief, coastal bathymetry, bump & roughness maps
    this.reliefMaps = buildWorldReliefMaps(this.geo.worldFeatures);

    // Offscreen 4096x2048 cotton-paper cartographic texture canvas
    this.texCanvas = document.createElement('canvas');
    this.texCanvas.width = TEX_W;
    this.texCanvas.height = TEX_H;
    this.texCtx = this.texCanvas.getContext('2d')!;
    this.paperNoisePattern = this.createCottonPaperPattern();

    this.equirectProj = d3Geo.geoEquirectangular().fitExtent(
      [
        [0, 0],
        [TEX_W, TEX_H],
      ],
      { type: 'Sphere' }
    );
    this.equirectPath = d3Geo.geoPath(this.equirectProj, this.texCtx);

    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    this.texture = new THREE.CanvasTexture(this.texCanvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = maxAniso;

    this.bumpTexture = new THREE.CanvasTexture(this.reliefMaps.bumpCanvas);
    this.bumpTexture.anisotropy = Math.min(8, maxAniso);

    this.roughnessTexture = new THREE.CanvasTexture(this.reliefMaps.roughnessCanvas);
    this.roughnessTexture.anisotropy = Math.min(8, maxAniso);

    // Lightweight 1024x512 translucent hover/selection overlay sphere (instant 60fps highlight without re-uploading 4K base)
    this.hoverCanvas = document.createElement('canvas');
    this.hoverCanvas.width = HOVER_TEX_W;
    this.hoverCanvas.height = HOVER_TEX_H;
    this.hoverCtx = this.hoverCanvas.getContext('2d')!;
    const hoverProj = d3Geo.geoEquirectangular().fitExtent(
      [
        [0, 0],
        [HOVER_TEX_W, HOVER_TEX_H],
      ],
      { type: 'Sphere' }
    );
    this.hoverPath = d3Geo.geoPath(hoverProj, this.hoverCtx);
    this.hoverTexture = new THREE.CanvasTexture(this.hoverCanvas);
    this.hoverTexture.colorSpace = THREE.SRGBColorSpace;

    this.globeGroup = new THREE.Group();
    this.scene.add(this.globeGroup);

    // Main sculpted embossed cotton-paper sphere (satin-varnished ocean vs matte embossed paper continents)
    const sphereGeo = new THREE.SphereGeometry(1, 112, 72);
    const sphereMat = new THREE.MeshStandardMaterial({
      map: this.texture,
      bumpMap: this.bumpTexture,
      bumpScale: 0.016,
      roughnessMap: this.roughnessTexture,
      roughness: 1.0,
      metalness: 0.02,
    });
    this.sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
    this.globeGroup.add(this.sphereMesh);

    // Lightweight translucent hover-fill layer just above globe surface
    const hoverGeo = new THREE.SphereGeometry(1.001, 96, 64);
    const hoverMat = new THREE.MeshBasicMaterial({
      map: this.hoverTexture,
      transparent: true,
      depthWrite: false,
    });
    this.hoverSphereMesh = new THREE.Mesh(hoverGeo, hoverMat);
    this.globeGroup.add(this.hoverSphereMesh);

    // True 3D Fresnel surface horizon sheen (crisp sunlit parchment-ivory rim hugging the globe edge)
    const innerRimGeo = new THREE.SphereGeometry(1.0032, 96, 64);
    const innerRimMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      uniforms: {
        uRimColor: { value: new THREE.Color(0xfff7e6) },
        uShadowRim: { value: new THREE.Color(0xc8b294) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uRimColor;
        uniform vec3 uShadowRim;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float ndotv = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
          float fresnel = pow(1.0 - ndotv, 3.5);
          // Slight warm light bias toward top-left key sun
          float sunBias = clamp(dot(normalize(vNormal), normalize(vec3(-0.6, 0.5, 0.6))) * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(uShadowRim, uRimColor, 0.45 + 0.55 * sunBias);
          float alpha = fresnel * mix(0.28, 0.54, sunBias);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(innerRimGeo, innerRimMat));

    // Tight delicate outer parchment-ivory edge mist separating the crisp globe horizon from the oak desk
    const outerHaloGeo = new THREE.SphereGeometry(1.028, 72, 48);
    const outerHaloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xdfd1bb) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float intensity = pow(clamp(0.56 - dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0), 3.4);
          gl_FragColor = vec4(uColor, intensity * 0.22);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(outerHaloGeo, outerHaloMat));

    // Crisp 3D vector coastlines, national borders & delicate China internal provincial borders
    const borderLines = this.buildVectorBorders();
    this.globeGroup.add(borderLines);

    const chinaProvLines = this.buildChinaProvinceBorders();
    this.globeGroup.add(chinaProvLines);

    this.pinsGroup = new THREE.Group();
    this.arcsGroup = new THREE.Group();
    this.globeGroup.add(this.pinsGroup);
    this.globeGroup.add(this.arcsGroup);

    // Aim camera initially toward Eurasia / East Asia (China, Japan & Europe gracefully framed)
    const initRot = this.lonLatToRotation(90, 31);
    this.rotY = initRot.rotY;
    this.rotX = initRot.rotX;
    this.applyRotation();

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.redrawTexture();
    this.animate();
  }

  private createCottonPaperPattern(): CanvasPattern | null {
    const p = document.createElement('canvas');
    p.width = 96;
    p.height = 96;
    const pctx = p.getContext('2d')!;
    pctx.clearRect(0, 0, 96, 96);
    for (let i = 0; i < 420; i++) {
      const x = Math.random() * 96;
      const y = Math.random() * 96;
      const dark = Math.random() > 0.5;
      pctx.fillStyle = dark ? 'rgba(130, 112, 88, 0.045)' : 'rgba(255, 252, 245, 0.08)';
      pctx.fillRect(x, y, 1.5, 1.5);
    }
    return this.texCtx.createPattern(p, 'repeat');
  }

  /** Compute globeGroup Euler angles (order 'XYZ') to bring (lon, lat) cleanly to front (+Z) */
  private lonLatToRotation(lon: number, lat: number): { rotY: number; rotX: number } {
    // Point at (lon, lat) has local vec (cosLat*cosLon, sinLat, -cosLat*sinLon).
    // Rotating around Y by angle a maps:
    //   x' = cosLat * cos(lon + a),  z' = -cosLat * sin(lon + a).
    // For x' = 0 and z' = +cosLat, we need lon + a = -π/2  =>  a = -lonRad - π/2.
    // Then Rx(+latRad) rotates (0, sinLat, cosLat) to (0, 0, +1).
    const lonRad = (lon * Math.PI) / 180;
    const latRad = (lat * Math.PI) / 180;
    const rotY = -lonRad - Math.PI / 2;
    const rotX = Math.max(-1.12, Math.min(1.12, latRad));
    return { rotY, rotX };
  }

  private applyRotation(): void {
    this.globeGroup.rotation.order = 'XYZ';
    this.globeGroup.rotation.x = this.rotX;
    this.globeGroup.rotation.y = this.rotY;
  }

  private buildVectorBorders(): THREE.LineSegments {
    const positions: number[] = [];
    const r = 1.0018;

    const pushRing = (ring: number[][]) => {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = lonLatToVec3(ring[i][0], ring[i][1], r);
        const b = lonLatToVec3(ring[i + 1][0], ring[i + 1][1], r);
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    };

    for (const f of this.geo.worldFeatures) {
      const g = f.geometry;
      if (g.type === 'Polygon') {
        for (const ring of g.coordinates) pushRing(ring);
      } else if (g.type === 'MultiPolygon') {
        for (const poly of g.coordinates) {
          for (const ring of poly) pushRing(ring);
        }
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: 0x7e6a52,
      transparent: true,
      opacity: 0.54,
    });
    return new THREE.LineSegments(geometry, material);
  }

  /** Delicate 3D vector provincial boundaries inside China right on the globe */
  private buildChinaProvinceBorders(): THREE.LineSegments {
    const positions: number[] = [];
    const r = 1.0015;
    const pushRing = (ring: number[][]) => {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = lonLatToVec3(ring[i][0], ring[i][1], r);
        const b = lonLatToVec3(ring[i + 1][0], ring[i + 1][1], r);
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    };

    for (const f of this.geo.chinaProvinces) {
      if (f.properties.adcode === '100000_JD') continue;
      const g = f.geometry;
      if (g.type === 'Polygon') {
        for (const ring of g.coordinates) pushRing(ring);
      } else if (g.type === 'MultiPolygon') {
        for (const poly of g.coordinates) {
          for (const ring of poly) pushRing(ring);
        }
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: 0x877056,
      transparent: true,
      opacity: 0.32,
    });
    return new THREE.LineSegments(geometry, material);
  }

  /** Elevated crisp borders for illuminated countries & China's outer contour */
  private rebuildLitBorders(): void {
    if (this.litBorderLines) {
      this.globeGroup.remove(this.litBorderLines);
      this.litBorderLines.geometry.dispose();
      (this.litBorderLines.material as THREE.Material).dispose();
      this.litBorderLines = null;
    }

    const positions: number[] = [];
    const r = 1.0024;
    const pushRing = (ring: number[][]) => {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = lonLatToVec3(ring[i][0], ring[i][1], r);
        const b = lonLatToVec3(ring[i + 1][0], ring[i + 1][1], r);
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    };

    for (const f of this.geo.worldFeatures) {
      const eff = this.getEffectiveRegionStatus(f.properties.id);
      if (eff.status !== 'visited' && eff.status !== 'home' && f.properties.id !== 'WORLD:CN') continue;
      const g = f.geometry;
      if (g.type === 'Polygon') {
        for (const ring of g.coordinates) pushRing(ring);
      } else if (g.type === 'MultiPolygon') {
        for (const poly of g.coordinates) {
          for (const ring of poly) pushRing(ring);
        }
      }
    }

    if (positions.length === 0) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: 0x5c4632,
      transparent: true,
      opacity: 0.78,
    });
    this.litBorderLines = new THREE.LineSegments(geometry, material);
    this.globeGroup.add(this.litBorderLines);
  }

  private updateHoverOutline(regionId: string | null): void {
    // 1. Update fast 1024x512 translucent hover fill texture
    const hctx = this.hoverCtx;
    hctx.clearRect(0, 0, HOVER_TEX_W, HOVER_TEX_H);

    if (this.hoverOutlineLine) {
      this.globeGroup.remove(this.hoverOutlineLine);
      this.hoverOutlineLine.geometry.dispose();
      (this.hoverOutlineLine.material as THREE.Material).dispose();
      this.hoverOutlineLine = null;
    }
    if (!regionId) {
      this.hoverTexture.needsUpdate = true;
      return;
    }
    const feat = this.geo.worldById.get(regionId);
    if (!feat) {
      this.hoverTexture.needsUpdate = true;
      return;
    }

    // Translucent warm-champagne / brass luminous hover highlight on the country surface
    hctx.save();
    hctx.beginPath();
    this.hoverPath(feat);
    hctx.fillStyle = 'rgba(188, 146, 86, 0.24)';
    hctx.fill();
    hctx.strokeStyle = 'rgba(255, 250, 240, 0.68)';
    hctx.lineWidth = 2.4;
    hctx.stroke();
    hctx.restore();
    this.hoverTexture.needsUpdate = true;

    // 2. Crisp elevated 3D vector border
    const positions: number[] = [];
    const r = 1.0036;
    const pushRing = (ring: number[][]) => {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = lonLatToVec3(ring[i][0], ring[i][1], r);
        const b = lonLatToVec3(ring[i + 1][0], ring[i + 1][1], r);
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    };
    const g = feat.geometry;
    if (g.type === 'Polygon') {
      for (const ring of g.coordinates) pushRing(ring);
    } else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates) {
        for (const ring of poly) pushRing(ring);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: 0x9e7338,
      transparent: true,
      opacity: 0.96,
    });
    this.hoverOutlineLine = new THREE.LineSegments(geometry, material);
    this.globeGroup.add(this.hoverOutlineLine);
  }

  private getEffectiveRegionStatus(regionId: string): {
    status: RegionRecord['status'];
    tint: string;
    chinaLitCount: number;
  } {
    const { regions, replayYearLimit } = this.currentState;
    const withinYear = (rec?: RegionRecord) => {
      if (!rec) return false;
      if (replayYearLimit === null) return true;
      const y = yearOf(rec.firstVisitedAt);
      return y === 0 || y <= replayYearLimit;
    };

    if (regionId === 'WORLD:CN') {
      const chinaLit = Object.values(regions).filter(
        (r) => r.scope === 'china' && (r.status === 'visited' || r.status === 'home') && withinYear(r)
      );
      if (chinaLit.length > 0) {
        return {
          status: chinaLit.some((r) => r.status === 'home') ? 'home' : 'visited',
          tint: '#C97B5D',
          chinaLitCount: chinaLit.length,
        };
      }
    }
    const rec = regions[regionId];
    if (rec && withinYear(rec)) {
      return {
        status: rec.status,
        tint: rec.tintColor || pickRegionWatercolor(regionId),
        chinaLitCount: 0,
      };
    }
    return { status: 'unexplored', tint: '#E5DDD0', chinaLitCount: 0 };
  }

  private redrawTexture(): void {
    const ctx = this.texCtx;
    ctx.clearRect(0, 0, TEX_W, TEX_H);

    // 1. Cached warm ivory ocean base with coastal shelf bathymetry, water-lining & graticules
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.reliefMaps.oceanBaseCanvas, 0, 0, TEX_W, TEX_H);

    const { regions, replayYearLimit } = this.currentState;
    const withinYear = (rec?: RegionRecord) => {
      if (!rec) return false;
      if (replayYearLimit === null) return true;
      const y = yearOf(rec.firstVisitedAt);
      return y === 0 || y <= replayYearLimit;
    };

    // Precompute visited Chinese provinces & cities for provincial-level depth on the 3D globe
    const chinaLitCities: Array<{ rec: RegionRecord; provinceCode: string; featureIndex: number }> = [];
    const litProvinceTint = new Map<string, string>();
    for (let i = 0; i < this.geo.chinaCities.length; i++) {
      const cf = this.geo.chinaCities[i];
      const rec = regions[cf.properties.id];
      if (!rec || !withinYear(rec)) continue;
      if (rec.status === 'visited' || rec.status === 'home') {
        chinaLitCities.push({
          rec,
          provinceCode: cf.properties.provinceCode || '',
          featureIndex: i,
        });
        if (cf.properties.provinceCode && !litProvinceTint.has(cf.properties.provinceCode)) {
          litProvinceTint.set(
            cf.properties.provinceCode,
            rec.tintColor || pickRegionWatercolor(cf.properties.id)
          );
        }
      }
    }

    // 2. Countries (unvisited linen vs layered botanical watercolor illuminated)
    for (const f of this.geo.worldFeatures) {
      const id = f.properties.id;
      const eff = this.getEffectiveRegionStatus(id);
      const isLit = eff.status === 'visited' || eff.status === 'home';
      const isWish = eff.status === 'wishlist';
      const isTransit = eff.status === 'transit';

      ctx.beginPath();
      this.equirectPath(f);

      if (id === 'WORLD:CN' && chinaLitCities.length > 0) {
        // China gets a refined warm terracotta veil so visited provinces & cities pop crisply inside it
        ctx.save();
        ctx.fillStyle = '#EFE4D6';
        ctx.fill();
        ctx.fillStyle = '#C97B5D';
        ctx.globalAlpha = 0.22;
        ctx.fill();
        ctx.restore();
      } else if (isLit) {
        ctx.save();
        ctx.fillStyle = '#F7F3EA';
        ctx.fill();
        ctx.fillStyle = eff.tint;
        ctx.globalAlpha = eff.status === 'home' ? 0.62 : 0.52;
        ctx.fill();
        // Watercolor outer pigment pooling edge
        ctx.globalAlpha = 0.82;
        ctx.strokeStyle = eff.tint;
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.restore();
      } else if (isWish) {
        ctx.fillStyle = '#EFE5D1';
        ctx.fill();
      } else if (isTransit) {
        ctx.fillStyle = '#E5E4DC';
        ctx.fill();
      } else {
        ctx.fillStyle = '#E7DFD1';
        ctx.fill();
      }
    }

    // 3. China internal provinces & visited cities right on the 3D globe (cartographic depth)
    if (this.geo.chinaProvinces.length > 0) {
      for (const pf of this.geo.chinaProvinces) {
        const adcode = pf.properties.adcode;
        if (adcode === '100000_JD') continue;
        const pTint = litProvinceTint.get(adcode);
        ctx.beginPath();
        this.equirectPath(pf);
        if (pTint) {
          ctx.save();
          ctx.fillStyle = '#F7F2E8';
          ctx.fill();
          ctx.fillStyle = pTint;
          ctx.globalAlpha = 0.56;
          ctx.fill();
          // Crisp watercolor province edge pooling
          ctx.globalAlpha = 0.84;
          ctx.strokeStyle = pTint;
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Highlight individual visited Chinese cities with subtle deeper botanical pigment
      for (const item of chinaLitCities) {
        const cf = this.geo.chinaCities[item.featureIndex];
        const tint = item.rec.tintColor || pickRegionWatercolor(cf.properties.id);
        ctx.save();
        ctx.beginPath();
        this.equirectPath(cf);
        ctx.fillStyle = tint;
        ctx.globalAlpha = 0.36;
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Engraved warm NW topographic shaded relief across all landmasses (zero palette shift!)
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.drawImage(this.reliefMaps.hillshadeCanvas, 0, 0, TEX_W, TEX_H);
    ctx.restore();

    // 5. Crisp cartographic inner-ivory & sepia coastline polish on lit regions + China
    ctx.save();
    for (const f of this.geo.worldFeatures) {
      const eff = this.getEffectiveRegionStatus(f.properties.id);
      if (eff.status !== 'visited' && eff.status !== 'home' && f.properties.id !== 'WORLD:CN') continue;
      ctx.beginPath();
      this.equirectPath(f);
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.55)';
      ctx.lineWidth = 3.0;
      ctx.stroke();
    }
    ctx.restore();

    // 6. Tactile cotton-paper fiber grain overlay
    if (this.paperNoisePattern) {
      ctx.fillStyle = this.paperNoisePattern;
      ctx.fillRect(0, 0, TEX_W, TEX_H);
    }

    this.texture.needsUpdate = true;
    this.rebuildLitBorders();
  }

  private rebuildPinsAndArcs(): void {
    // Clear existing pins & arcs cleanly
    while (this.pinsGroup.children.length > 0) {
      const child = this.pinsGroup.children.pop()!;
      this.disposeObject(child);
    }
    while (this.arcsGroup.children.length > 0) {
      const child = this.arcsGroup.children.pop()!;
      this.disposeObject(child);
    }
    this.sparkMeshes = [];

    const { regions, showFlightArcs, replayYearLimit } = this.currentState;
    const withinYear = (rec?: RegionRecord) => {
      if (!rec) return false;
      if (replayYearLimit === null) return true;
      const y = yearOf(rec.firstVisitedAt);
      return y === 0 || y <= replayYearLimit;
    };

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd9b36a,
      emissive: 0x473314,
      emissiveIntensity: 0.25,
      roughness: 0.34,
      metalness: 0.28,
    });
    const homeMat = new THREE.MeshStandardMaterial({
      color: 0xa67446,
      emissive: 0x331f0f,
      emissiveIntensity: 0.22,
      roughness: 0.36,
      metalness: 0.24,
    });
    const wishMat = new THREE.MeshStandardMaterial({
      color: 0xc29b58,
      emissive: 0x3a2b12,
      emissiveIntensity: 0.2,
      roughness: 0.42,
      metalness: 0.2,
    });
    const stemMat = new THREE.MeshStandardMaterial({
      color: 0x8e724a,
      roughness: 0.45,
      metalness: 0.2,
    });

    const pinHeadGeo = new THREE.SphereGeometry(0.0155, 16, 12);
    const tinyCityDotGeo = new THREE.SphereGeometry(0.0082, 12, 10);
    const stemGeo = new THREE.CylinderGeometry(0.0022, 0.0014, 0.036, 8);
    const ringGeo = new THREE.RingGeometry(0.016, 0.023, 24);

    const addBrassPin = (lon: number, lat: number, isHome: boolean, isWish = false) => {
      const normal = lonLatToVec3(lon, lat, 1).normalize();
      const pin = new THREE.Group();
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      pin.quaternion.copy(quat);
      pin.position.copy(normal.clone().multiplyScalar(1.002));

      if (isWish) {
        const ring = new THREE.Mesh(ringGeo, wishMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.003;
        pin.add(ring);
      } else {
        const stem = new THREE.Mesh(stemGeo, stemMat);
        stem.position.y = 0.018;
        pin.add(stem);

        const head = new THREE.Mesh(pinHeadGeo, isHome ? homeMat : brassMat);
        head.position.y = 0.038;
        pin.add(head);

        if (isHome) {
          const halo = new THREE.Mesh(ringGeo, brassMat);
          halo.rotation.x = -Math.PI / 2;
          halo.position.y = 0.004;
          pin.add(halo);
        }
      }
      this.pinsGroup.add(pin);
    };

    const chronoPoints: Array<{ center: [number, number]; date: string; id: string }> = [];

    // World country pins
    for (const f of this.geo.worldFeatures) {
      const id = f.properties.id;
      const rec = regions[id];
      if (!rec || !withinYear(rec)) continue;
      if (rec.status === 'visited' || rec.status === 'home') {
        addBrassPin(f.properties.center[0], f.properties.center[1], rec.status === 'home');
        chronoPoints.push({
          center: f.properties.center,
          date: rec.firstVisitedAt || '2024-01-01',
          id,
        });
      } else if (rec.status === 'wishlist') {
        addBrassPin(f.properties.center[0], f.properties.center[1], false, true);
      }
    }

    // Also place luminous miniature brass dots for visited Chinese cities right on the 3D globe!
    const chinaLitCities = Object.values(regions).filter(
      (r) => r.scope === 'china' && (r.status === 'visited' || r.status === 'home') && withinYear(r)
    );
    if (chinaLitCities.length > 0) {
      // One main China anchor in chronological flight arcs
      const earliestChina = [...chinaLitCities].sort((a, b) =>
        (a.firstVisitedAt || '').localeCompare(b.firstVisitedAt || '')
      )[0];
      chronoPoints.push({
        center: [104.2, 35.8],
        date: earliestChina.firstVisitedAt || '2023-01-01',
        id: 'WORLD:CN',
      });
      for (const cRec of chinaLitCities) {
        const meta = this.geo.allById.get(cRec.regionId);
        if (!meta) continue;
        const pos = lonLatToVec3(meta.center[0], meta.center[1], 1.007);
        const dot = new THREE.Mesh(tinyCityDotGeo, cRec.status === 'home' ? homeMat : brassMat);
        dot.position.copy(pos);
        this.pinsGroup.add(dot);
      }
    }

    // 3D graceful dotted golden flight arcs (segmented 3D golden capsules so they stay crisp & unmistakable on Windows WebGL)
    if (showFlightArcs && chronoPoints.length >= 2) {
      chronoPoints.sort((a, b) => a.date.localeCompare(b.date));
      const sparkGeo = new THREE.SphereGeometry(0.011, 12, 12);
      const sparkMat = new THREE.MeshBasicMaterial({ color: 0xd9ac57 });
      const dashMat = new THREE.MeshBasicMaterial({
        color: 0xb9914f,
        transparent: true,
        opacity: 0.86,
      });

      for (let i = 0; i < chronoPoints.length - 1; i++) {
        const start = lonLatToVec3(chronoPoints[i].center[0], chronoPoints[i].center[1], 1.008);
        const end = lonLatToVec3(chronoPoints[i + 1].center[0], chronoPoints[i + 1].center[1], 1.008);
        const dist = start.distanceTo(end);
        if (dist < 0.05) continue;

        const mid = start.clone().add(end).multiplyScalar(0.5);
        const lift = 1.02 + Math.min(0.45, dist * 0.28);
        mid.normalize().multiplyScalar(lift);

        const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
        const dashCount = Math.max(10, Math.min(28, Math.round(dist * 16)));
        const shadowPositions: number[] = [];
        for (let d = 0; d < dashCount; d++) {
          const t0 = d / dashCount;
          const t1 = Math.min(1, t0 + 0.55 / dashCount);
          const p0 = curve.getPoint(t0);
          const p1 = curve.getPoint(t1);
          const segCurve = new THREE.LineCurve3(p0, p1);
          const tubeGeo = new THREE.TubeGeometry(segCurve, 1, 0.0034, 5, false);
          this.arcsGroup.add(new THREE.Mesh(tubeGeo, dashMat));

          // Grounded surface shadow projection directly below the elevated flight arc
          const g0 = p0.clone().normalize().multiplyScalar(1.0026);
          const g1 = p1.clone().normalize().multiplyScalar(1.0026);
          shadowPositions.push(g0.x, g0.y, g0.z, g1.x, g1.y, g1.z);
        }
        if (shadowPositions.length > 0) {
          const sGeo = new THREE.BufferGeometry();
          sGeo.setAttribute('position', new THREE.Float32BufferAttribute(shadowPositions, 3));
          const sMat = new THREE.LineBasicMaterial({
            color: 0x6e5438,
            transparent: true,
            opacity: 0.22,
          });
          this.arcsGroup.add(new THREE.LineSegments(sGeo, sMat));
        }

        const spark = new THREE.Mesh(sparkGeo, sparkMat);
        this.arcsGroup.add(spark);
        this.sparkMeshes.push({
          mesh: spark,
          curve,
          phase: (i * 0.37) % 1,
          speed: 0.14 + (i % 3) * 0.025,
        });
      }
    }
  }

  private disposeObject(obj: THREE.Object3D): void {
    obj.traverse((o) => {
      if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
      const mat = (o as THREE.Mesh).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    });
  }

  public updateState(next: GlobeStateInput): void {
    const regionsChanged =
      next.regions !== this.currentState.regions ||
      next.replayYearLimit !== this.currentState.replayYearLimit ||
      next.showFlightArcs !== this.currentState.showFlightArcs;
    const hoverChanged = next.hoveredId !== this.currentState.hoveredId;
    const selectedChanged = next.selectedId !== this.currentState.selectedId;

    this.currentState = next;

    if (regionsChanged) {
      this.redrawTexture();
      this.rebuildPinsAndArcs();
    }
    if (hoverChanged || selectedChanged) {
      this.updateHoverOutline(next.hoveredId || next.selectedId);
    }
  }

  public flyTo(lon: number, lat: number, zoomZ?: number): void {
    const { rotY, rotX } = this.lonLatToRotation(lon, lat);
    // Shortest angular path around Y
    let diff = rotY - this.rotY;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.targetRotY = this.rotY + diff;
    this.targetRotX = rotX;
    if (typeof zoomZ === 'number') {
      this.targetCameraZ = Math.max(2.1, Math.min(4.7, zoomZ));
    }
  }

  public resetView(): void {
    this.velX = 0;
    this.velY = 0;
    this.flyTo(90, 31, 3.85);
  }

  public projectLonLatToScreen(lon: number, lat: number): { x: number; y: number; visible: boolean } {
    const local = lonLatToVec3(lon, lat, 1.02);
    const world = local.clone().applyEuler(this.globeGroup.rotation);
    const visible = world.z > 0.05;
    const ndc = world.project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: ((ndc.x + 1) / 2) * rect.width,
      y: ((1 - ndc.y) / 2) * rect.height,
      visible,
    };
  }

  private pickCountryAtClient(clientX: number, clientY: number): {
    regionId: string | null;
    screenPos: { x: number; y: number };
  } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    this.pointer.x = (x / rect.width) * 2 - 1;
    this.pointer.y = -(y / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.sphereMesh, false);
    if (hits.length === 0) return { regionId: null, screenPos: { x, y } };

    const localPt = this.globeGroup.worldToLocal(hits[0].point.clone());
    const [lon, lat] = vec3ToLonLat(localPt);
    const feat = findWorldCountryAt(this.geo, lon, lat);
    return {
      regionId: feat?.properties.id || null,
      screenPos: { x, y },
    };
  }

  private bindEvents(): void {
    const el = this.renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.dragMoved = false;
      this.downX = e.clientX;
      this.downY = e.clientY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.velX = 0;
      this.velY = 0;
      this.targetRotX = null;
      this.targetRotY = null;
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
        const scale = (this.cameraZ / 3.0) * 0.0052;
        this.rotY += dx * scale;
        this.rotX = Math.max(-1.22, Math.min(1.22, this.rotX + dy * scale));
        this.velY = dx * scale;
        this.velX = dy * scale;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        return;
      }

      const picked = this.pickCountryAtClient(e.clientX, e.clientY);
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
        const picked = this.pickCountryAtClient(e.clientX, e.clientY);
        this.callbacks.onClick(picked.regionId, picked.regionId ? picked.screenPos : null);
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      const picked = this.pickCountryAtClient(e.clientX, e.clientY);
      if (picked.regionId === 'WORLD:CN' && this.callbacks.onDoubleClickChina) {
        this.callbacks.onDoubleClickChina();
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.targetCameraZ = Math.max(2.1, Math.min(4.7, this.targetCameraZ + e.deltaY * 0.0015));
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

  private handleResize(): void {
    if (this.destroyed) return;
    const w = Math.max(this.container.clientWidth, 320);
    const h = Math.max(this.container.clientHeight, 320);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private animate = (): void => {
    if (this.destroyed || this.paused) return;
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());

    if (this.targetRotY !== null && this.targetRotX !== null) {
      this.rotY += (this.targetRotY - this.rotY) * Math.min(1, dt * 5.2);
      this.rotX += (this.targetRotX - this.rotX) * Math.min(1, dt * 5.2);
      if (Math.abs(this.targetRotY - this.rotY) < 0.002 && Math.abs(this.targetRotX - this.rotX) < 0.002) {
        this.targetRotY = null;
        this.targetRotX = null;
      }
    } else if (!this.dragging) {
      this.rotY += this.velY;
      this.rotX = Math.max(-1.22, Math.min(1.22, this.rotX + this.velX));
      this.velY *= 0.92;
      this.velX *= 0.92;
      if (Math.abs(this.velY) < 0.00005 && Math.abs(this.velX) < 0.00005) {
        // Ultra-calm subtle celestial drift when idle & nothing selected
        if (!this.currentState.selectedId && !this.currentState.hoveredId) {
          this.rotY += dt * 0.008;
        }
      }
    }

    this.cameraZ += (this.targetCameraZ - this.cameraZ) * Math.min(1, dt * 7.5);
    this.camera.position.z = this.cameraZ;
    this.applyRotation();

    // Animate golden motes along 3D flight arcs
    for (const s of this.sparkMeshes) {
      s.phase = (s.phase + dt * s.speed) % 1;
      s.curve.getPoint(s.phase, s.mesh.position);
    }

    this.renderer.render(this.scene, this.camera);
  };

  /** Pause WebGL rendering cleanly while transitioning or inside a memory room to free 100% GPU frames */
  public setPaused(val: boolean): void {
    if (this.paused === val || this.destroyed) return;
    this.paused = val;
    if (val) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else {
      this.clock.getDelta();
      this.animate();
    }
  }

  public destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    const cleanup = (this as unknown as { _cleanup?: () => void })._cleanup;
    if (cleanup) cleanup();
    this.texture.dispose();
    this.bumpTexture.dispose();
    this.roughnessTexture.dispose();
    this.hoverTexture.dispose();
    this.disposeObject(this.scene);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
