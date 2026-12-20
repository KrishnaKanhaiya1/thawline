import type { CorridorPoint } from './schema';

export type RoadSegmentState = 'FREEZE_RISK' | 'SHADED_COOL' | 'SUNLIT';

export interface RouteFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: { state: RoadSegmentState };
    geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
  }>;
}

export function classifyPointState(point: CorridorPoint, slotIndex: number): RoadSegmentState {
  const isSunlit = point.sunlitMask[slotIndex] === '1';
  if (isSunlit) return 'SUNLIT';
  return point.freezeRisk ? 'FREEZE_RISK' : 'SHADED_COOL';
}

/**
 * Coalesces contiguous highway points with identical shadow/freeze state into
 * minimal GeoJSON LineStrings so 60fps time-scrubbing stays ultra-light.
 * Endpoints overlap by 1 vertex so zero visual gaps appear between colored spans.
 */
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
        const interpLon = prev.lon + (pt.lon - prev.lon) * frac;
        const interpLat = prev.lat + (pt.lat - prev.lat) * frac;
        coords.push([interpLon, interpLat]);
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
      // Connect seamlessly across boundary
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

export function buildFreezeOnlyGeoJson(
  points: CorridorPoint[],
  slotIndex: number,
): RouteFeatureCollection {
  const all = buildCoalescedRouteGeoJson(points, slotIndex);
  return {
    type: 'FeatureCollection',
    features: all.features.filter((f) => f.properties.state === 'FREEZE_RISK'),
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
      const lat = a.lat + (b.lat - a.lat) * t;
      const lon = a.lon + (b.lon - a.lon) * t;
      const elevationM = a.elevationM + (b.elevationM - a.elevationM) * t;
      const dLon = (b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
      const dLat = b.lat - a.lat;
      const bearingDeg = ((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360;
      return {
        lat,
        lon,
        km: targetKm,
        elevationM,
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
