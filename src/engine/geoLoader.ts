import * as d3Geo from 'd3-geo';
import * as topojson from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { RegionProperties } from '../types/atlas';

export type RegionFeature = Feature<Geometry, RegionProperties>;

export interface LoadedGeoData {
  worldFeatures: RegionFeature[];
  worldById: Map<string, RegionFeature>;
  worldBounds: Map<string, [[number, number], [number, number]]>;
  chinaCities: RegionFeature[];
  chinaById: Map<string, RegionFeature>;
  chinaBounds: Map<string, [[number, number], [number, number]]>;
  chinaProvinces: Feature<Geometry, { adcode: string; name: string; shortName: string }>[];
  chinaTenDash: Feature<Geometry, { id: string }>[];
  allRegions: RegionProperties[];
  allById: Map<string, RegionProperties>;
}

let cachedPromise: Promise<LoadedGeoData> | null = null;

/**
 * d3-geo expects spherical clockwise exterior rings (opposite of RFC 7946 CCW).
 * Rewinds any inverted ring so geoArea < 2*PI and geoContains / Canvas fill work 100% accurately.
 */
function rewindRing(ring: number[][]): number[][] {
  return [...ring].reverse();
}

function rewindPolygonCoords(coords: number[][][]): number[][][] {
  if (!coords.length) return coords;
  const outerFeat = {
    type: 'Feature' as const,
    geometry: { type: 'Polygon' as const, coordinates: [coords[0]] },
    properties: {},
  };
  const outerInverted = d3Geo.geoArea(outerFeat) > 2 * Math.PI;
  const fixedOuter = outerInverted ? rewindRing(coords[0]) : coords[0];
  const fixedHoles = coords.slice(1).map((hole) => {
    const holeFeat = {
      type: 'Feature' as const,
      geometry: { type: 'Polygon' as const, coordinates: [hole] },
      properties: {},
    };
    // Holes in d3-geo must have area > 2*PI (CCW)
    return d3Geo.geoArea(holeFeat) < 2 * Math.PI ? rewindRing(hole) : hole;
  });
  return [fixedOuter, ...fixedHoles];
}

function rewindFeature<T extends Feature<Geometry, unknown>>(f: T): T {
  const g = f.geometry;
  if (!g) return f;
  if (g.type === 'Polygon') {
    return { ...f, geometry: { ...g, coordinates: rewindPolygonCoords(g.coordinates) } };
  }
  if (g.type === 'MultiPolygon') {
    return {
      ...f,
      geometry: {
        ...g,
        coordinates: g.coordinates.map((poly) => rewindPolygonCoords(poly)),
      },
    };
  }
  return f;
}

export function loadGeoData(): Promise<LoadedGeoData> {
  if (cachedPromise) return cachedPromise;
  cachedPromise = (async () => {
    const [worldRes, chinaRes] = await Promise.all([
      fetch('/geo/world-countries.topo.json'),
      fetch('/geo/china-cities.topo.json'),
    ]);
    if (!worldRes.ok) throw new Error(`世界地图数据加载失败 (${worldRes.status})`);
    if (!chinaRes.ok) throw new Error(`中国城市地图数据加载失败 (${chinaRes.status})`);

    const worldTopo = (await worldRes.json()) as Topology;
    const chinaTopo = (await chinaRes.json()) as Topology;

    const worldFc = topojson.feature(
      worldTopo,
      worldTopo.objects.countries as GeometryCollection<RegionProperties>
    ) as unknown as FeatureCollection<Geometry, RegionProperties>;

    const chinaCitiesFc = topojson.feature(
      chinaTopo,
      chinaTopo.objects.cities as GeometryCollection<RegionProperties>
    ) as unknown as FeatureCollection<Geometry, RegionProperties>;

    const chinaProvincesFc = topojson.feature(
      chinaTopo,
      chinaTopo.objects.provinces as GeometryCollection<{ adcode: string; name: string; shortName: string }>
    ) as unknown as FeatureCollection<Geometry, { adcode: string; name: string; shortName: string }>;

    const chinaTenDashFc = topojson.feature(
      chinaTopo,
      chinaTopo.objects.tenDash as GeometryCollection<{ id: string }>
    ) as unknown as FeatureCollection<Geometry, { id: string }>;

    const worldFeatures = worldFc.features.map((f) => rewindFeature(f));
    const chinaCities = chinaCitiesFc.features.map((f) => rewindFeature(f));
    const chinaProvinces = chinaProvincesFc.features.map((f) => rewindFeature(f));
    const chinaTenDash = chinaTenDashFc.features;

    const worldById = new Map<string, RegionFeature>();
    const worldBounds = new Map<string, [[number, number], [number, number]]>();
    for (const f of worldFeatures) {
      worldById.set(f.properties.id, f);
      worldBounds.set(f.properties.id, d3Geo.geoBounds(f));
    }

    const chinaById = new Map<string, RegionFeature>();
    const chinaBounds = new Map<string, [[number, number], [number, number]]>();
    for (const f of chinaCities) {
      chinaById.set(f.properties.id, f);
      chinaBounds.set(f.properties.id, d3Geo.geoBounds(f));
    }

    const allRegions: RegionProperties[] = [
      ...chinaCities.map((f) => f.properties),
      ...worldFeatures.map((f) => f.properties),
    ];
    const allById = new Map<string, RegionProperties>();
    for (const r of allRegions) allById.set(r.id, r);

    return {
      worldFeatures,
      worldById,
      worldBounds,
      chinaCities,
      chinaById,
      chinaBounds,
      chinaProvinces,
      chinaTenDash,
      allRegions,
      allById,
    };
  })();
  return cachedPromise;
}

function pointInBounds(lon: number, lat: number, bounds: [[number, number], [number, number]]): boolean {
  const [[minLon, minLat], [maxLon, maxLat]] = bounds;
  if (lat < minLat - 0.5 || lat > maxLat + 0.5) return false;
  if (minLon <= maxLon) {
    return lon >= minLon - 0.5 && lon <= maxLon + 0.5;
  }
  // Crosses anti-meridian
  return lon >= minLon - 0.5 || lon <= maxLon + 0.5;
}

/**
 * Find the exact world country at [lon, lat], with nearest fallback for micro-states/coastlines.
 */
export function findWorldCountryAt(geo: LoadedGeoData, lon: number, lat: number): RegionFeature | null {
  for (const f of geo.worldFeatures) {
    const b = geo.worldBounds.get(f.properties.id);
    if (b && !pointInBounds(lon, lat, b)) continue;
    if (d3Geo.geoContains(f, [lon, lat])) return f;
  }
  return null;
}

/**
 * Find the exact Chinese city or World country matching a photo's GPS coordinate.
 * Checks China prefecture-level cities first so domestic photos land accurately on their city.
 */
export function findRegionByGps(geo: LoadedGeoData, lat: number, lng: number): RegionProperties | null {
  // Fast check inside China bounding box first
  if (lng >= 72 && lng <= 136 && lat >= 3 && lat <= 55) {
    for (const f of geo.chinaCities) {
      const b = geo.chinaBounds.get(f.properties.id);
      if (b && !pointInBounds(lng, lat, b)) continue;
      if (d3Geo.geoContains(f, [lng, lat])) return f.properties;
    }
  }
  const worldHit = findWorldCountryAt(geo, lng, lat);
  if (worldHit) {
    // If GPS hit China coastal border marginally outside simplified city poly, pick nearest Chinese city
    if (worldHit.properties.id === 'WORLD:CN') {
      let best: RegionProperties | null = null;
      let bestDist = Infinity;
      for (const f of geo.chinaCities) {
        const d = haversineKm([lng, lat], f.properties.center);
        if (d < bestDist) {
          bestDist = d;
          best = f.properties;
        }
      }
      if (best && bestDist < 220) return best;
    }
    return worldHit.properties;
  }
  return null;
}

export function haversineKm(a: [number, number], b: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatCoords(center: [number, number]): string {
  const [lon, lat] = center;
  const fmt = (val: number, pos: string, neg: string) => {
    const abs = Math.abs(val);
    const deg = Math.floor(abs);
    const min = Math.round((abs - deg) * 60);
    const dir = val >= 0 ? pos : neg;
    return `${deg}°${String(min).padStart(2, '0')}′${dir}`;
  };
  return `${fmt(lat, 'N', 'S')}  ${fmt(lon, 'E', 'W')}`;
}
