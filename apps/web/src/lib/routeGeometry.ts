import type { CorridorPoint } from './schema';

export type RoadSegmentState = 'ICY_SHADE' | 'WARM_SHADE' | 'SUNLIT';

export interface RouteFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: { state: RoadSegmentState };
    geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
  }>;
}

export function classifyPointState(point: CorridorPoint, slotIndex: number): RoadSegmentState {
  if (point.sunlitMask[slotIndex] === '1') return 'SUNLIT';
  return point.freezeRisk ? 'ICY_SHADE' : 'WARM_SHADE';
}

export function buildCoalescedRouteGeoJson(
  points: CorridorPoint[],
  slotIndex: number,
  maxProgressKm?: number,
): RouteFeatureCollection {
  const features: RouteFeatureCollection['features'] = [];
  if (points.length < 2) return { type: 'FeatureCollection', features };

  let currentState: RoadSegmentState | null = null;
  let coords: Array<[number, number]> = [];

  for (let i = 0; i < points.length; i++) {
    const pt = points[i]!;
    if (maxProgressKm !== undefined && i > 0 && pt.km > maxProgressKm) {
      const prev = points[i - 1]!;
      if (prev.km < maxProgressKm) {
        const span = pt.km - prev.km;
        const frac = span > 0 ? (maxProgressKm - prev.km) / span : 0;
        coords.push([prev.lon + (pt.lon - prev.lon) * frac, prev.lat + (pt.lat - prev.lat) * frac]);
      }
      break;
    }

    const state = classifyPointState(pt, slotIndex);
    if (currentState === null) {
      currentState = state;
      coords = [[pt.lon, pt.lat]];
    } else if (state === currentState) {
      coords.push([pt.lon, pt.lat]);
    } else {
      coords.push([pt.lon, pt.lat]);
      features.push({
        type: 'Feature',
        properties: { state: currentState },
        geometry: { type: 'LineString', coordinates: coords },
      });
      currentState = state;
      coords = [[pt.lon, pt.lat]];
    }
  }

  if (currentState !== null && coords.length >= 2) {
    features.push({
      type: 'Feature',
      properties: { state: currentState },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  return { type: 'FeatureCollection', features };
}

export function buildIcyOnlyGeoJson(
  points: CorridorPoint[],
  slotIndex: number,
): RouteFeatureCollection {
  const all = buildCoalescedRouteGeoJson(points, slotIndex);
  return {
    type: 'FeatureCollection',
    features: all.features.filter((f) => f.properties.state === 'ICY_SHADE'),
  };
}

export function buildPointFeatureCollection(points: CorridorPoint[]) {
  return {
    type: 'FeatureCollection' as const,
    features: points.map((p) => ({
      type: 'Feature' as const,
      properties: {
        index: p.index,
        km: p.km,
        elevationM: p.elevationM,
      },
      geometry: {
        type: 'Point' as const,
        coordinates: [p.lon, p.lat] as [number, number],
      },
    })),
  };
}

export interface InterpolatedVehicle {
  lat: number;
  lon: number;
  km: number;
  elevationM: number;
  bearingDeg: number;
  pointIndex: number;
}

export function interpolateCorridorAtKm(
  points: CorridorPoint[],
  targetKm: number,
): InterpolatedVehicle {
  if (points.length === 0) {
    return { lat: 0, lon: 0, km: 0, elevationM: 0, bearingDeg: 0, pointIndex: 0 };
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  if (targetKm <= first.km) {
    return {
      lat: first.lat,
      lon: first.lon,
      km: first.km,
      elevationM: first.elevationM,
      bearingDeg: 0,
      pointIndex: first.index,
    };
  }
  if (targetKm >= last.km) {
    return {
      lat: last.lat,
      lon: last.lon,
      km: last.km,
      elevationM: last.elevationM,
      bearingDeg: 0,
      pointIndex: last.index,
    };
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (targetKm >= a.km && targetKm <= b.km) {
      const span = b.km - a.km;
      const t = span > 0 ? (targetKm - a.km) / span : 0;
      const dLon = (b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
      const dLat = b.lat - a.lat;
      const bearingDeg = ((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360;
      return {
        lat: a.lat + (b.lat - a.lat) * t,
        lon: a.lon + (b.lon - a.lon) * t,
        km: targetKm,
        elevationM: a.elevationM + (b.elevationM - a.elevationM) * t,
        bearingDeg,
        pointIndex: t < 0.5 ? a.index : b.index,
      };
    }
  }

  return {
    lat: last.lat,
    lon: last.lon,
    km: last.km,
    elevationM: last.elevationM,
    bearingDeg: 0,
    pointIndex: last.index,
  };
}

export function getCorridorBounds(
  points: CorridorPoint[],
  fallback: [[number, number], [number, number]],
): [[number, number], [number, number]] {
  if (points.length < 2) return fallback;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const p of points) {
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
  }
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}
